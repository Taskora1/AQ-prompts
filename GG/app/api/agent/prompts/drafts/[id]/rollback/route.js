import { readAgentJson, runAgentAction } from '@/lib/agent-api-http';
import { rollbackPromptDraft } from '@/lib/agent-api-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// POST /api/agent/prompts/drafts/{id}/rollback — restore a prior draft
// version ({ versionId }). Current draft is snapshotted first.
export async function POST(request, { params }) {
  const { id } = await params;
  return runAgentAction(request, {
    allowedScopes: ['draft'],
    action: 'prompt.rollback',
    actionGroup: 'write',
    entityType: 'prompt',
    entityKey: String(id),
    endpoint: '/api/agent/prompts/drafts/[id]/rollback',
    handler: async () => {
      const body = await readAgentJson(request);
      return rollbackPromptDraft(Number(id), Number(body.versionId));
    },
  });
}
