import { runPreviewAction } from '@/lib/agent-api-http';
import { getBlogPreviewData } from '@/lib/agent-api-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// GET /api/agent/preview/blog/{slug}?token=… — signed, noindex preview
// DATA for owner review (JSON, not a public page). Without a valid
// signed token the draft bearer token is required.
export async function GET(request, { params }) {
  const { slug } = await params;
  return runPreviewAction(request, {
    kind: 'blog',
    key: slug,
    handler: async () => getBlogPreviewData(slug),
  });
}
