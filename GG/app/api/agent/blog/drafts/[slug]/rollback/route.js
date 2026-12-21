import { readAgentJson, runAgentAction } from '@/lib/agent-api-http';
import { rollbackBlogDraft } from '@/lib/agent-api-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// POST /api/agent/blog/drafts/{slug}/rollback — restore a prior draft
// version ({ versionId }). Current draft is snapshotted first.
export async function POST(request, { params }) {
  const { slug } = await params;
  return runAgentAction(request, {
    allowedScopes: ['draft'],
    action: 'blog.rollback',
    actionGroup: 'write',
    entityType: 'blog',
    entityKey: slug,
    endpoint: '/api/agent/blog/drafts/[slug]/rollback',
    handler: async () => {
      const body = await readAgentJson(request);
      return rollbackBlogDraft(slug, Number(body.versionId));
    },
  });
}
