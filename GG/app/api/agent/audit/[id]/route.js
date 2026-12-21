import { AgentApiError } from '@/lib/agent-api-core';
import { getAgentAuditById } from '@/lib/agent-api-db';
import { runAgentAction } from '@/lib/agent-api-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// GET /api/agent/audit/{id} — read one audit record (no token values,
// no raw IP, no draft content are ever stored in the audit log).
export async function GET(request, { params }) {
  const { id } = await params;
  return runAgentAction(request, {
    allowedScopes: ['draft', 'approval', 'publish'],
    action: 'audit.get',
    entityKey: String(id),
    endpoint: '/api/agent/audit/[id]',
    handler: async () => {
      const audit = await getAgentAuditById(Number(id));
      if (!audit) throw new AgentApiError('Audit record not found.', { status: 404, code: 'NOT_FOUND' });
      return { audit };
    },
  });
}
