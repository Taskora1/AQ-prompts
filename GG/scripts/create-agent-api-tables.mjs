// Migration artifact for the agent API tables (audit log, content
// versions, approval records). Additive only: three NEW tables plus
// indexes; no existing table is altered and no row is touched.
//
// IMPORTANT — do NOT run this against production without explicit owner
// approval ([REVIEW] merge/deploy approval must name this migration).
// Following the established pattern (agent_messages, blog_posts), the
// live D1 tables are created by ensureAgentApiTables()
// (src/lib/agent-api-db.js) on the first AUTHENTICATED agent request
// after deploy. Run this script only through
// scripts/run-database-migration.mjs to keep the Neon backup schema in
// sync. The DDL is imported from src/lib/agent-api-db.js so both paths
// use one source of truth.
//
// Rollback: dropping agent_api_audit_log, agent_api_versions, and
// agent_api_approvals removes only agent API history. Code rollback
// (reverting the PR) does not need the tables dropped; the routes simply
// stop existing.
import { getPgPool } from '../src/lib/db.js';
import {
  AGENT_API_INDEX_SQL,
  CREATE_AGENT_API_APPROVALS_TABLE_SQL,
  CREATE_AGENT_API_AUDIT_TABLE_SQL,
  CREATE_AGENT_API_VERSIONS_TABLE_SQL,
} from '../src/lib/agent-api-db.js';

const TABLES = ['agent_api_audit_log', 'agent_api_versions', 'agent_api_approvals'];

try {
  const db = getPgPool();

  console.log('Creating agent API tables (if missing)...');
  await db.query(CREATE_AGENT_API_AUDIT_TABLE_SQL);
  await db.query(CREATE_AGENT_API_VERSIONS_TABLE_SQL);
  await db.query(CREATE_AGENT_API_APPROVALS_TABLE_SQL);
  for (const sql of AGENT_API_INDEX_SQL) {
    await db.query(sql);
  }

  for (const table of TABLES) {
    const result = await db.query(
      `SELECT to_regclass($1) AS table_name, COUNT(*)::int AS rows FROM ${table}`,
      [table],
    );
    console.log('Table:', result.rows[0].table_name, '| Rows:', result.rows[0].rows);
  }

  console.log('Done: agent API tables are ready.');
} catch (error) {
  console.error('Failed to create agent API tables:', error.message);
  process.exitCode = 1;
} finally {
  await getPgPool().end();
}
