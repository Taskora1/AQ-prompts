// Agent API storage — audit log, content versions (rollback), and user
// approval records for the scoped /api/agent/* routes.
//
// These three tables are NEW and additive: no existing table is altered,
// and nothing here touches blog_posts/prompts rows. Table creation
// follows the established codebase pattern (ensureBlogTable in blog-db.js,
// ensureAgentMessagesTable in agent-messages-db.js): CREATE TABLE IF NOT
// EXISTS through the pool on first use, so the live D1 copy is created on
// the first AUTHENTICATED agent request after deploy — an unauthenticated
// request can never trigger DDL. scripts/create-agent-api-tables.mjs is
// the reviewable migration artifact for the Neon backup schema and
// imports the same DDL from here (one source of truth).
//
// [REVIEW] Merge/deploy approval must explicitly include this additive
// table creation. Rollback of the code does not drop these tables; they
// hold only agent audit/version/approval rows and can be dropped later
// by a separate approved migration if the API is retired.
//
// All SQL is Postgres dialect; the D1 translator (pg-to-d1.js) rewrites it
// for SQLite (SERIAL, TIMESTAMPTZ, JSONB, NOW(), ::text/::int casts).

import { getPgPool } from './db.js';

export const CREATE_AGENT_API_AUDIT_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS agent_api_audit_log (
  id SERIAL PRIMARY KEY,
  actor_scope TEXT NOT NULL,
  action TEXT NOT NULL,
  action_group TEXT NOT NULL DEFAULT 'read',
  entity_type TEXT NOT NULL DEFAULT '',
  entity_key TEXT NOT NULL DEFAULT '',
  endpoint TEXT NOT NULL DEFAULT '',
  result TEXT NOT NULL DEFAULT 'success',
  content_hash TEXT NOT NULL DEFAULT '',
  ip_hash TEXT NOT NULL DEFAULT '',
  details JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)
`;

export const CREATE_AGENT_API_VERSIONS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS agent_api_versions (
  id SERIAL PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_key TEXT NOT NULL,
  version_no INTEGER NOT NULL,
  content_hash TEXT NOT NULL DEFAULT '',
  snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  actor_scope TEXT NOT NULL DEFAULT 'draft',
  reason TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)
`;

export const CREATE_AGENT_API_APPROVALS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS agent_api_approvals (
  id SERIAL PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_key TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  approved_by_label TEXT NOT NULL DEFAULT 'owner',
  approval_note TEXT NOT NULL DEFAULT '',
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)
`;

export const AGENT_API_INDEX_SQL = [
  `CREATE INDEX IF NOT EXISTS idx_agent_api_audit_created
     ON agent_api_audit_log (created_at DESC, id DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_agent_api_audit_group_created
     ON agent_api_audit_log (action_group, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_agent_api_versions_entity
     ON agent_api_versions (entity_type, entity_key, version_no DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_agent_api_approvals_entity
     ON agent_api_approvals (entity_type, entity_key, id DESC)`,
];

let agentApiTablesEnsured = false;

export async function ensureAgentApiTables() {
  if (agentApiTablesEnsured) return;
  const db = getPgPool();
  await db.query(CREATE_AGENT_API_AUDIT_TABLE_SQL);
  await db.query(CREATE_AGENT_API_VERSIONS_TABLE_SQL);
  await db.query(CREATE_AGENT_API_APPROVALS_TABLE_SQL);
  for (const sql of AGENT_API_INDEX_SQL) {
    await db.query(sql);
  }
  agentApiTablesEnsured = true;
}

// --- Audit -------------------------------------------------------------------
// Never store token values, raw IPs, or draft content here. ip_hash is a
// truncated SHA-256 of the client IP (enough to spot abuse patterns).

export async function insertAgentAudit({
  actorScope,
  action,
  actionGroup = 'read',
  entityType = '',
  entityKey = '',
  endpoint = '',
  result = 'success',
  contentHash = '',
  ipHash = '',
  details = {},
}) {
  const inserted = await getPgPool().query(
    `
      INSERT INTO agent_api_audit_log (
        actor_scope, action, action_group, entity_type, entity_key,
        endpoint, result, content_hash, ip_hash, details
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)
      RETURNING id, created_at::text AS "createdAt"
    `,
    [
      actorScope,
      action,
      actionGroup,
      entityType,
      String(entityKey),
      endpoint,
      result,
      contentHash,
      ipHash,
      JSON.stringify(details || {}),
    ],
  );
  const row = inserted.rows[0] || {};
  return { id: Number(row.id), createdAt: row.createdAt || '' };
}

export async function getAgentAuditById(id) {
  const result = await getPgPool().query(
    `
      SELECT
        id, actor_scope AS "actorScope", action,
        action_group AS "actionGroup", entity_type AS "entityType",
        entity_key AS "entityKey", endpoint, result,
        content_hash AS "contentHash", details,
        created_at::text AS "createdAt"
      FROM agent_api_audit_log
      WHERE id = $1
      LIMIT 1
    `,
    [id],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    ...row,
    id: Number(row.id),
    details: row.details && typeof row.details === 'object' ? row.details : {},
  };
}

// Rate-limit / publish-cadence counter. Counts successful actions in one
// group since an ISO timestamp. Text comparison of ISO timestamps works
// on both Neon (timestamptz) and D1 (ISO text) for this shape.
export async function countAgentActionsSince(actionGroup, sinceIso) {
  const result = await getPgPool().query(
    `
      SELECT COUNT(*)::int AS total
      FROM agent_api_audit_log
      WHERE action_group = $1
        AND result = 'success'
        AND created_at >= $2
    `,
    [actionGroup, sinceIso],
  );
  return Number(result.rows[0]?.total || 0);
}

// --- Versions / rollback -------------------------------------------------------
// A snapshot of the draft BEFORE each agent update/rollback/publish, so
// any agent change can be rolled back to the exact prior draft state.

export async function insertAgentVersion({
  entityType,
  entityKey,
  contentHash = '',
  snapshot,
  actorScope = 'draft',
  reason = '',
}) {
  const db = getPgPool();
  const current = await db.query(
    `
      SELECT COALESCE(MAX(version_no), 0)::int AS latest
      FROM agent_api_versions
      WHERE entity_type = $1 AND entity_key = $2
    `,
    [entityType, String(entityKey)],
  );
  const versionNo = Number(current.rows[0]?.latest || 0) + 1;
  const inserted = await db.query(
    `
      INSERT INTO agent_api_versions (
        entity_type, entity_key, version_no, content_hash, snapshot,
        actor_scope, reason
      ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)
      RETURNING id, version_no AS "versionNo", created_at::text AS "createdAt"
    `,
    [
      entityType,
      String(entityKey),
      versionNo,
      contentHash,
      JSON.stringify(snapshot || {}),
      actorScope,
      reason,
    ],
  );
  const row = inserted.rows[0] || {};
  return {
    id: Number(row.id),
    versionNo: Number(row.versionNo || versionNo),
    createdAt: row.createdAt || '',
  };
}

export async function listAgentVersions(entityType, entityKey, { limit = 20 } = {}) {
  const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 50);
  const result = await getPgPool().query(
    `
      SELECT
        id, version_no AS "versionNo", content_hash AS "contentHash",
        actor_scope AS "actorScope", reason,
        created_at::text AS "createdAt"
      FROM agent_api_versions
      WHERE entity_type = $1 AND entity_key = $2
      ORDER BY version_no DESC
      LIMIT $3
    `,
    [entityType, String(entityKey), safeLimit],
  );
  return result.rows.map((row) => ({
    id: Number(row.id),
    versionNo: Number(row.versionNo),
    contentHash: row.contentHash || '',
    actorScope: row.actorScope || '',
    reason: row.reason || '',
    createdAt: row.createdAt || '',
  }));
}

export async function getAgentVersion(entityType, entityKey, versionId) {
  const result = await getPgPool().query(
    `
      SELECT
        id, version_no AS "versionNo", content_hash AS "contentHash",
        snapshot, actor_scope AS "actorScope", reason,
        created_at::text AS "createdAt"
      FROM agent_api_versions
      WHERE entity_type = $1 AND entity_key = $2 AND id = $3
      LIMIT 1
    `,
    [entityType, String(entityKey), versionId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    id: Number(row.id),
    versionNo: Number(row.versionNo),
    contentHash: row.contentHash || '',
    snapshot: row.snapshot && typeof row.snapshot === 'object' ? row.snapshot : {},
    actorScope: row.actorScope || '',
    reason: row.reason || '',
    createdAt: row.createdAt || '',
  };
}

// --- Approvals -----------------------------------------------------------------
// One approval record per explicit user approval, bound to the exact
// content hash approved. Publish consumes it; a consumed or expired
// approval can never publish again.

export async function insertAgentApproval({
  entityType,
  entityKey,
  contentHash,
  approvedByLabel = 'owner',
  approvalNote = '',
  expiresAt,
}) {
  const inserted = await getPgPool().query(
    `
      INSERT INTO agent_api_approvals (
        entity_type, entity_key, content_hash, approved_by_label,
        approval_note, expires_at
      ) VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING id, expires_at::text AS "expiresAt",
        created_at::text AS "createdAt"
    `,
    [entityType, String(entityKey), contentHash, approvedByLabel, approvalNote, expiresAt],
  );
  const row = inserted.rows[0] || {};
  return {
    id: Number(row.id),
    entityType,
    entityKey: String(entityKey),
    contentHash,
    approvedByLabel,
    approvalNote,
    expiresAt: row.expiresAt || expiresAt,
    createdAt: row.createdAt || '',
  };
}

export async function getLatestAgentApproval(entityType, entityKey) {
  const result = await getPgPool().query(
    `
      SELECT
        id, content_hash AS "contentHash",
        approved_by_label AS "approvedByLabel",
        approval_note AS "approvalNote",
        expires_at::text AS "expiresAt",
        consumed_at::text AS "consumedAt",
        created_at::text AS "createdAt"
      FROM agent_api_approvals
      WHERE entity_type = $1 AND entity_key = $2 AND consumed_at IS NULL
      ORDER BY id DESC
      LIMIT 1
    `,
    [entityType, String(entityKey)],
  );
  const row = result.rows[0];
  if (!row) return null;
  return { ...row, id: Number(row.id) };
}

export async function consumeAgentApproval(id) {
  const result = await getPgPool().query(
    `
      UPDATE agent_api_approvals
      SET consumed_at = NOW()
      WHERE id = $1 AND consumed_at IS NULL
      RETURNING id
    `,
    [id],
  );
  return Boolean(result.rows[0]);
}
