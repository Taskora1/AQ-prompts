import { runAgentAction } from '@/lib/agent-api-http';
import { listAgentCategories } from '@/lib/agent-api-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// GET /api/agent/categories — existing photo categories, READ ONLY.
// The agent API cannot create, edit, or delete categories, and category
// collection pages are never turned into blog posts through this API.
export async function GET(request) {
  return runAgentAction(request, {
    allowedScopes: ['draft'],
    action: 'categories.list',
    endpoint: '/api/agent/categories',
    handler: async () => ({ categories: await listAgentCategories() }),
  });
}
