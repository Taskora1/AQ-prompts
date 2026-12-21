import { readAgentJson, runAgentAction } from '@/lib/agent-api-http';
import { attachAgentPromptImage } from '@/lib/agent-api-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// POST /api/agent/prompts/drafts/{id}/images — attach an uploaded
// image ({ url, alt, label }) to a prompt draft. Preview label forces
// generationTested=false; tested needs date + tool.
export async function POST(request, { params }) {
  const { id } = await params;
  return runAgentAction(request, {
    allowedScopes: ['draft'],
    action: 'prompt.attach_image',
    actionGroup: 'write',
    entityType: 'prompt',
    entityKey: String(id),
    endpoint: '/api/agent/prompts/drafts/[id]/images',
    handler: async () => attachAgentPromptImage(Number(id), await readAgentJson(request)),
  });
}
