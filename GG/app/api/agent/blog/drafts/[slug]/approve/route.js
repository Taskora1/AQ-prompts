import { readAgentJson, runAgentAction } from '@/lib/agent-api-http';
import { approveBlogDraft } from '@/lib/agent-api-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// POST /api/agent/blog/drafts/{slug}/approve — OWNER approval record.
// Approval-scope token only (never held by the SEO agent); requires
// explicitUserApproval: true and the exact reviewed contentHash.
export async function POST(request, { params }) {
  const { slug } = await params;
  return runAgentAction(request, {
    allowedScopes: ['approval'],
    action: 'blog.approve',
    actionGroup: 'write',
    entityType: 'blog',
    entityKey: slug,
    endpoint: '/api/agent/blog/drafts/[slug]/approve',
    handler: async () => approveBlogDraft(slug, await readAgentJson(request)),
  });
}
