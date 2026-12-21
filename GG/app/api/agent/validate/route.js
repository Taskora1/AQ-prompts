import { readAgentJson, runAgentAction } from '@/lib/agent-api-http';
import { validateAgentDraft } from '@/lib/agent-api-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// POST /api/agent/validate — validate blog/prompt draft input WITHOUT
// saving: sanitized markup, prompt/FAQ blocks, labels, SEO, live
// internal links, and topical warnings.
export async function POST(request) {
  return runAgentAction(request, {
    allowedScopes: ['draft'],
    action: 'validate',
    endpoint: '/api/agent/validate',
    handler: async () => validateAgentDraft(await readAgentJson(request)),
  });
}
