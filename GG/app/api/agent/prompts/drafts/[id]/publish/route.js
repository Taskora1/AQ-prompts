import { runAgentAction } from '@/lib/agent-api-http';
import { publishPromptDraft } from '@/lib/agent-api-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// POST /api/agent/prompts/drafts/{id}/publish — publish gate.
// Publish-scope token only; live owner approval + daily cadence required.
export async function POST(request, { params }) {
  const { id } = await params;
  return runAgentAction(request, {
    allowedScopes: ['publish'],
    action: 'prompt.publish',
    actionGroup: 'publish',
    entityType: 'prompt',
    entityKey: String(id),
    endpoint: '/api/agent/prompts/drafts/[id]/publish',
    handler: async () => publishPromptDraft(Number(id)),
  });
}
