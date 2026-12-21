import { runAgentAction } from '@/lib/agent-api-http';
import { publishBlogDraft } from '@/lib/agent-api-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// POST /api/agent/blog/drafts/{slug}/publish — publish gate.
// Publish-scope token only; needs a live owner approval record bound to
// the current content hash and stays inside the daily publish cadence.
export async function POST(request, { params }) {
  const { slug } = await params;
  return runAgentAction(request, {
    allowedScopes: ['publish'],
    action: 'blog.publish',
    actionGroup: 'publish',
    entityType: 'blog',
    entityKey: slug,
    endpoint: '/api/agent/blog/drafts/[slug]/publish',
    handler: async () => publishBlogDraft(slug),
  });
}
