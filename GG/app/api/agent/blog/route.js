import { runAgentAction } from '@/lib/agent-api-http';
import { listAgentBlogDrafts } from '@/lib/agent-api-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// GET /api/agent/blog — draft list only (published pages are public).
export async function GET(request) {
  const params = new URL(request.url).searchParams;
  return runAgentAction(request, {
    allowedScopes: ['draft'],
    action: 'blog.list_drafts',
    entityType: 'blog',
    endpoint: '/api/agent/blog',
    handler: async () => listAgentBlogDrafts({
      page: Number(params.get('page')) || 1,
      pageSize: Number(params.get('pageSize')) || 30,
    }),
  });
}
