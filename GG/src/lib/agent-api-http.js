// Agent API HTTP layer — shared route-handler wrapper for /api/agent/*.
//
// Every agent route goes through here so the security rules cannot drift
// between endpoints:
// - Bearer-token auth with separate scopes (draft / approval / publish).
//   The admin session cookie is never read or accepted here.
// - Fail closed: an unset scope token disables that scope (503), a wrong
//   token is 401, a valid token of the wrong scope is 403.
// - Rate limits counted from the audit log (daily write/upload/publish
//   caps; publish defaults to 1/day per the owner's cadence rule).
// - Every authenticated action is audit-logged (scope, action, entity,
//   result, content hash, hashed IP). Token values are never logged.
// - Responses are JSON with Cache-Control: no-store; preview responses
//   additionally carry X-Robots-Tag: noindex.

import { NextResponse } from 'next/server';

import {
  AGENT_API_VERSION,
  AGENT_ENV_NAMES,
  AgentApiError,
  configuredScopes,
  envLimit,
  parseBearerToken,
  rateLimitDecision,
  resolveAgentScope,
  sha256Hex,
  signPreviewToken,
  verifyPreviewToken,
} from './agent-api-core.js';
import {
  countAgentActionsSince,
  ensureAgentApiTables,
  insertAgentAudit,
} from './agent-api-db.js';
import { getClientIp } from './rate-limit.js';

export const AGENT_RATE_LIMITS = {
  write: { envName: AGENT_ENV_NAMES.dailyWriteLimit, fallback: 100 },
  upload: { envName: AGENT_ENV_NAMES.dailyUploadLimit, fallback: 60 },
  publish: { envName: AGENT_ENV_NAMES.dailyPublishLimit, fallback: 1 },
  read: { envName: null, fallback: 1000 },
};

function json(body, status = 200, extraHeaders = {}) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', ...extraHeaders },
  });
}

export function agentErrorResponse(error) {
  if (error instanceof AgentApiError) {
    return json(
      { success: false, error: error.message, code: error.code, ...(error.fields ? { fields: error.fields } : {}) },
      error.status,
    );
  }
  console.error('Agent API error:', error?.message || 'unknown');
  return json({ success: false, error: 'The agent API request could not be completed.', code: 'INTERNAL_ERROR' }, 500);
}

function startOfUtcDayIso(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
}

// Authenticate one request for an allowed-scope list. Returns the scope
// or throws AgentApiError. Approval/publish scopes do not inherit draft
// rights and vice versa — each token does exactly its own job.
export function authenticateAgent(request, allowedScopes) {
  const configured = configuredScopes();
  const anyConfigured = allowedScopes.some((scope) => configured[scope]);
  if (!anyConfigured) {
    throw new AgentApiError(
      'This agent API scope is not configured. Set the scope token env var (name only in docs) to enable it.',
      { status: 503, code: 'AGENT_API_DISABLED' },
    );
  }
  const token = parseBearerToken(request);
  const scope = resolveAgentScope(token);
  if (!scope) {
    throw new AgentApiError('Unauthorized.', { status: 401, code: 'UNAUTHORIZED' });
  }
  if (!allowedScopes.includes(scope)) {
    throw new AgentApiError(
      `The ${scope} token cannot perform this action.`,
      { status: 403, code: 'SCOPE_FORBIDDEN' },
    );
  }
  return scope;
}

async function assertRateLimit(actionGroup) {
  const config = AGENT_RATE_LIMITS[actionGroup] || AGENT_RATE_LIMITS.read;
  const limit = config.envName ? envLimit(process.env, config.envName, config.fallback) : config.fallback;
  const count = await countAgentActionsSince(actionGroup, startOfUtcDayIso());
  const decision = rateLimitDecision({ count, limit });
  if (!decision.allowed) {
    throw new AgentApiError(
      `Daily ${actionGroup} limit reached (${limit}/day). Try again tomorrow or raise the limit env var with owner approval.`,
      { status: 429, code: 'RATE_LIMITED', fields: { actionGroup, limit, count } },
    );
  }
  return decision;
}

// Wrap one route action: auth -> ensure tables -> rate limit -> run ->
// audit. `entity` may be a function of the result for create endpoints
// where the key is only known after the write.
export async function runAgentAction(request, {
  allowedScopes = ['draft'],
  action,
  actionGroup = 'read',
  entityType = '',
  entityKey = '',
  endpoint = '',
  auditDetails = {},
  handler,
}) {
  let scope = null;
  const ipHash = sha256Hex(getClientIp(request)).slice(0, 32);
  try {
    scope = authenticateAgent(request, allowedScopes);
    await ensureAgentApiTables();
    await assertRateLimit(actionGroup);
    const result = await handler(scope);
    const resolvedKey = typeof entityKey === 'function' ? entityKey(result) : entityKey;
    const audit = await insertAgentAudit({
      actorScope: scope,
      action,
      actionGroup,
      entityType,
      entityKey: resolvedKey,
      endpoint,
      result: 'success',
      contentHash: result?.contentHash || '',
      ipHash,
      details: auditDetails,
    }).catch((error) => {
      console.error('Agent API audit insert failed:', error?.message || 'unknown');
      return null;
    });
    return json({ success: true, ...result, ...(audit ? { auditId: audit.id } : {}) });
  } catch (error) {
    if (scope && error instanceof AgentApiError && error.status !== 429) {
      await insertAgentAudit({
        actorScope: scope,
        action,
        actionGroup,
        entityType,
        entityKey: typeof entityKey === 'function' ? '' : entityKey,
        endpoint,
        result: 'failure',
        ipHash,
        details: { ...auditDetails, code: error.code },
      }).catch(() => {});
    }
    return agentErrorResponse(error);
  }
}

export async function readAgentJson(request) {
  try {
    const body = await request.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new AgentApiError('Request body must be a JSON object.', { status: 400, code: 'INVALID_BODY' });
    }
    return body;
  } catch (error) {
    if (error instanceof AgentApiError) throw error;
    throw new AgentApiError('Invalid JSON request body.', { status: 400, code: 'INVALID_BODY' });
  }
}

export function agentHealth() {
  return {
    version: AGENT_API_VERSION,
    scopesConfigured: configuredScopes(),
    envNames: Object.values(AGENT_ENV_NAMES),
    rateLimitsPerDay: Object.fromEntries(
      Object.entries(AGENT_RATE_LIMITS).map(([group, config]) => [
        group,
        config.envName ? envLimit(process.env, config.envName, config.fallback) : config.fallback,
      ]),
    ),
    deleteSupported: false,
    adminCookieAccepted: false,
  };
}

// Signed preview link creation (draft scope). Without a preview secret
// the endpoint still returns the preview data path, which then requires
// the draft bearer token instead of a signed link.
export function makePreviewLink({ kind, key, contentHash }) {
  const secret = process.env[AGENT_ENV_NAMES.previewSecret];
  const path = kind === 'blog' ? `/api/agent/preview/blog/${key}` : `/api/agent/preview/prompts/${key}`;
  const token = signPreviewToken({ kind, key: String(key), hash: contentHash }, secret);
  return {
    previewPath: path,
    signedPreviewPath: token ? `${path}?token=${token}` : null,
    signed: Boolean(token),
    expiresInSeconds: token ? 3600 : null,
    noindex: true,
    note: token
      ? 'Signed preview link expires in 1 hour and is noindex/no-store.'
      : 'AGENT_API_PREVIEW_SECRET is not set; preview data requires the draft bearer token.',
  };
}

// Preview data access: signed token (owner review link) OR draft bearer.
// Either way the response is noindex + no-store JSON preview data.
export async function runPreviewAction(request, { kind, key, handler }) {
  try {
    const token = new URL(request.url).searchParams.get('token');
    const secret = process.env[AGENT_ENV_NAMES.previewSecret];
    const payload = token ? verifyPreviewToken(token, secret) : null;
    if (!payload || payload.kind !== kind || String(payload.key) !== String(key)) {
      authenticateAgent(request, ['draft']);
    }
    await ensureAgentApiTables();
    const result = await handler();
    return json(
      { success: true, ...result },
      200,
      { 'X-Robots-Tag': 'noindex, nofollow' },
    );
  } catch (error) {
    return agentErrorResponse(error);
  }
}
