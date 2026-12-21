import { AgentApiError } from '@/lib/agent-api-core';
import { makePreviewLink, runAgentAction } from '@/lib/agent-api-http';
import { getAgentPrompt, listDraftVersions } from '@/lib/agent-api-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// POST /api/agent/prompts/drafts/{id}/preview — signed noindex preview
// link (or bearer-only preview data path) plus version list.
export async function POST(request, { params }) {
  const { id } = await params;
  return runAgentAction(request, {
    allowedScopes: ['draft'],
    action: 'prompt.preview',
    entityType: 'prompt',
    entityKey: String(id),
    endpoint: '/api/agent/prompts/drafts/[id]/preview',
    handler: async () => {
      const promptId = Number(id);
      if (!Number.isSafeInteger(promptId) || promptId <= 0) {
        throw new AgentApiError('Invalid prompt ID.', { status: 400, code: 'INVALID_ID' });
      }
      const prompt = await getAgentPrompt(promptId);
      return {
        prompt,
        ...makePreviewLink({ kind: 'prompt', key: promptId, contentHash: prompt.contentHash }),
        versions: await listDraftVersions('prompt', String(promptId)),
      };
    },
  });
}
