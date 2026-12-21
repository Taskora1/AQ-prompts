import { readAgentJson, runAgentAction } from '@/lib/agent-api-http';
import { createAgentBlogDraft } from '@/lib/agent-api-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// POST /api/agent/blog/drafts — create a blog DRAFT (status forced draft).
export async function POST(request) {
  return runAgentAction(request, {
    allowedScopes: ['draft'],
    action: 'blog.create_draft',
    actionGroup: 'write',
    entityType: 'blog',
    entityKey: (result) => result.post.slug,
    endpoint: '/api/agent/blog/drafts',
    handler: async () => createAgentBlogDraft(await readAgentJson(request)),
  });
}
