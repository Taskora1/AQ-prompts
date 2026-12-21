import { readAgentJson, runAgentAction } from '@/lib/agent-api-http';
import { updateAgentBlogDraft } from '@/lib/agent-api-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// PUT /api/agent/blog/drafts/{slug} — update a blog DRAFT only.
// Published pages, slug changes, and canonical changes are refused.
export async function PUT(request, { params }) {
  const { slug } = await params;
  return runAgentAction(request, {
    allowedScopes: ['draft'],
    action: 'blog.update_draft',
    actionGroup: 'write',
    entityType: 'blog',
    entityKey: slug,
    endpoint: '/api/agent/blog/drafts/[slug]',
    handler: async () => updateAgentBlogDraft(slug, await readAgentJson(request)),
  });
}
