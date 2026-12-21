import { readAgentJson, runAgentAction } from '@/lib/agent-api-http';
import { approvePromptDraft } from '@/lib/agent-api-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// POST /api/agent/prompts/drafts/{id}/approve — OWNER approval record.
// Approval-scope token only; explicitUserApproval + exact contentHash.
export async function POST(request, { params }) {
  const { id } = await params;
  return runAgentAction(request, {
    allowedScopes: ['approval'],
    action: 'prompt.approve',
    actionGroup: 'write',
    entityType: 'prompt',
    entityKey: String(id),
    endpoint: '/api/agent/prompts/drafts/[id]/approve',
    handler: async () => approvePromptDraft(Number(id), await readAgentJson(request)),
  });
}
