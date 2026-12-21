import { agentHealth, runAgentAction } from '@/lib/agent-api-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// GET /api/agent/health — draft-token scope + configuration check.
// Reports env var NAMES and configured booleans only, never values.
export async function GET(request) {
  return runAgentAction(request, {
    allowedScopes: ['draft'],
    action: 'health',
    endpoint: '/api/agent/health',
    handler: async (scope) => ({ scope, ...agentHealth() }),
  });
}
