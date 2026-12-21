import { AgentApiError } from '@/lib/agent-api-core';
import { readAgentJson, runAgentAction } from '@/lib/agent-api-http';
import { getAgentPrompt, updateAgentPromptDraft } from '@/lib/agent-api-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function parseId(value) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new AgentApiError('Invalid prompt ID.', { status: 400, code: 'INVALID_ID' });
  }
  return id;
}

// GET /api/agent/prompts/drafts/{id} — read one prompt.
export async function GET(request, { params }) {
  const { id } = await params;
  return runAgentAction(request, {
    allowedScopes: ['draft'],
    action: 'prompt.get',
    entityType: 'prompt',
    entityKey: String(id),
    endpoint: '/api/agent/prompts/drafts/[id]',
    handler: async () => ({ prompt: await getAgentPrompt(parseId(id)) }),
  });
}

// PUT /api/agent/prompts/drafts/{id} — update a prompt DRAFT only.
export async function PUT(request, { params }) {
  const { id } = await params;
  return runAgentAction(request, {
    allowedScopes: ['draft'],
    action: 'prompt.update_draft',
    actionGroup: 'write',
    entityType: 'prompt',
    entityKey: String(id),
    endpoint: '/api/agent/prompts/drafts/[id]',
    handler: async () => updateAgentPromptDraft(parseId(id), await readAgentJson(request)),
  });
}
