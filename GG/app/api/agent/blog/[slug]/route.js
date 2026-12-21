import { runAgentAction } from '@/lib/agent-api-http';
import { getAgentBlogPost } from '@/lib/agent-api-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// GET /api/agent/blog/{slug} — read one post (draft or published).
export async function GET(request, { params }) {
  const { slug } = await params;
  return runAgentAction(request, {
    allowedScopes: ['draft'],
    action: 'blog.get',
    entityType: 'blog',
    entityKey: slug,
    endpoint: '/api/agent/blog/[slug]',
    handler: async () => ({ post: await getAgentBlogPost(slug) }),
  });
}
