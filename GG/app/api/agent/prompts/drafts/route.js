import { readAgentJson, runAgentAction } from '@/lib/agent-api-http';
import { createAgentPromptDraft } from '@/lib/agent-api-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// POST /api/agent/prompts/drafts — create an image-prompt DRAFT.
// Images need alt + preview/tested label; preview forces
// generationTested=false. Categories must already exist.
export async function POST(request) {
  return runAgentAction(request, {
    allowedScopes: ['draft'],
    action: 'prompt.create_draft',
    actionGroup: 'write',
    entityType: 'prompt',
    entityKey: (result) => String(result.prompt.id),
    endpoint: '/api/agent/prompts/drafts',
    handler: async () => createAgentPromptDraft(await readAgentJson(request)),
  });
}
