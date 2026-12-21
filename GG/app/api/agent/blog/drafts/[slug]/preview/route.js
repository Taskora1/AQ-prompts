import { makePreviewLink, runAgentAction } from '@/lib/agent-api-http';
import { getAgentBlogPost, listDraftVersions } from '@/lib/agent-api-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// POST /api/agent/blog/drafts/{slug}/preview — signed noindex preview
// link (or bearer-only preview data path) plus version list.
export async function POST(request, { params }) {
  const { slug } = await params;
  return runAgentAction(request, {
    allowedScopes: ['draft'],
    action: 'blog.preview',
    entityType: 'blog',
    entityKey: slug,
    endpoint: '/api/agent/blog/drafts/[slug]/preview',
    handler: async () => {
      const post = await getAgentBlogPost(slug);
      return {
        post,
        ...makePreviewLink({ kind: 'blog', key: slug, contentHash: post.contentHash }),
        versions: await listDraftVersions('blog', slug),
      };
    },
  });
}
