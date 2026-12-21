import { runPreviewAction } from '@/lib/agent-api-http';
import { getPromptPreviewData } from '@/lib/agent-api-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// GET /api/agent/preview/prompts/{id}?token=… — signed, noindex preview
// DATA for owner review (JSON, not a public page).
export async function GET(request, { params }) {
  const { id } = await params;
  return runPreviewAction(request, {
    kind: 'prompt',
    key: String(id),
    handler: async () => getPromptPreviewData(Number(id)),
  });
}
