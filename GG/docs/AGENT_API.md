# Agent API (`/api/agent/*`)

Scoped HTTPS API so the SEO agent can prepare **draft** blog posts and
image prompts with full TipTap markup, without the admin session cookie
and without publish rights. Merging/deploying this code does not publish
anything; every scope stays disabled until its token env var is set.

## Token scopes (env var names only — values live in the secret store)

| Env var | Holder | Can do |
|---|---|---|
| `AGENT_API_TOKEN` | SEO agent | Draft create/update, validate, preview links, media upload, rollback, read drafts/categories/audit |
| `AGENT_API_APPROVAL_TOKEN` | Owner only, never the agent | Record explicit user approval for one exact draft version |
| `AGENT_API_PUBLISH_TOKEN` | Owner-controlled publisher | Publish an approved draft inside the daily cadence |
| `AGENT_API_PREVIEW_SECRET` | Server only | Sign noindex preview links (1 hour) |
| `AGENT_API_DAILY_WRITE_LIMIT` | Optional, default 100 | Draft writes per UTC day |
| `AGENT_API_DAILY_UPLOAD_LIMIT` | Optional, default 60 | Media uploads per UTC day |
| `AGENT_API_DAILY_PUBLISH_LIMIT` | Optional, default 1 | Publishes per UTC day (raise 1 → 2 → 3 only with owner approval) |

Auth is `Authorization: Bearer <token>`. The admin cookie is never read.
Unset scope = 503 (fail closed), wrong token = 401, wrong scope = 403.
Rotating/revoking a scope = change/remove its env var; the site keeps
running either way.

## Endpoints

- `GET /api/agent/health` — version, configured scopes, rate limits.
- `GET /api/agent/blog` — draft list. `GET /api/agent/blog/{slug}` — read one post.
- `POST /api/agent/blog/drafts` — create blog draft (status forced `draft`).
- `PUT /api/agent/blog/drafts/{slug}` — update blog draft only. Published
  pages, slug changes, and canonical changes are refused (`[REVIEW]`).
- `POST /api/agent/prompts/drafts` — create image-prompt draft.
- `GET|PUT /api/agent/prompts/drafts/{id}` — read/update prompt draft only.
- `POST /api/agent/prompts/drafts/{id}/images` — attach uploaded image
  `{url, alt, label}`.
- `POST /api/agent/media/upload` — Cloudinary upload with watermark
  (multipart `file` or JSON `imageBase64`). `alt` + `label` mandatory.
- `GET /api/agent/categories` — existing photo categories, **read only**.
  No category create/edit/delete; collection pages never become blog posts.
- `POST /api/agent/validate` — validate `{type: "blog"|"prompt", ...}`
  without saving (sanitized markup, blocks, labels, SEO, live links).
- `POST /api/agent/blog/drafts/{slug}/preview` and
  `POST /api/agent/prompts/drafts/{id}/preview` — signed noindex preview
  link + version list.
- `GET /api/agent/preview/blog/{slug}?token=…` /
  `GET /api/agent/preview/prompts/{id}?token=…` — noindex, no-store
  preview **data** (JSON) for owner review; draft bearer also accepted.
- `POST …/approve` — approval-scope only. Body must include
  `explicitUserApproval: true` and the exact reviewed `contentHash`.
- `POST …/publish` — publish-scope only. Re-validates, requires a live
  approval bound to the current hash, enforces the daily cadence,
  snapshots a version, publishes through the existing writers,
  revalidates, and submits to IndexNow.
- `POST …/rollback` — `{versionId}` restores a prior draft snapshot;
  the current draft is snapshotted first, so rollback is reversible.
- `GET /api/agent/audit/{id}` — one audit record.

There is **no delete endpoint**, and no users/password/template/CSS/DNS
surface. Wrong drafts are fixed by update/rollback or removed by the
owner in the admin panel.

## Markup rules (TipTap-compatible)

Blog `contentHtml` is allowlist-sanitized to the editor's HTML:
h1–h6, p, strong/b, em/i, u, s/strike, mark, code, pre, blockquote,
ul/ol/li, a, img, table parts, br, hr, span, figure/figcaption, sup/sub.
Script/iframe/form/svg/etc. are removed with contents; event handlers
and unknown attributes are stripped; unsafe hrefs are errors.

- Prompt block, exactly as the editor saves it:
  `<pre class="prompt-block" data-title="Title"><code>prompt text</code></pre>`
  Empty prompt blocks are errors (not silently dropped).
- FAQ block, exactly as the editor saves it:
  `<div class="faq-block"><h2>Frequently Asked Questions</h2><h3>Q</h3><p>A</p></div>`
  One FAQ section per post; the `faqs` field is synced from markup.
- Internal links must be live (HTTP 200 on the canonical origin) and
  get topical-overlap warnings. External links get `rel="noopener
  noreferrer"`. Images in markup must be Cloudinary/Vercel-Blob URLs
  with alt text — upload through the media endpoint first.
- A number in the title/SEO title ("12 … Prompts") must match the real
  prompt-block count.

## Image honesty rules

Every image carries `label: "preview" | "tested"` plus alt text.

- `preview` = generated preview only. It forces
  `generationTested: false`, always.
- `tested` = real tested result. `generationTested: true` additionally
  requires `generationTestedDate` (yyyy-mm-dd) and
  `generationTestedTool`, and no preview-labelled image may be attached.

## Audit, versions, approvals, rate limits

Three **new, additive** tables (no existing table altered):
`agent_api_audit_log`, `agent_api_versions`, `agent_api_approvals`.
Following the codebase pattern (`blog_posts`, `agent_messages`), they are
created by `ensureAgentApiTables()` on the first **authenticated** agent
request after deploy; `scripts/create-agent-api-tables.mjs` is the
reviewable migration artifact for the Neon backup.
**[REVIEW] Merge/deploy approval must explicitly include this additive
table creation.**

- Audit: scope, action, entity, endpoint, result, content hash, hashed
  IP, small details object. Never token values, raw IPs, or content.
- Versions: snapshot before every update/rollback/publish.
- Approvals: bound to the exact content hash, expire in 7 days, consumed
  by publish. Any edit after approval closes the gate again.
- Rate limits are counted from the audit log per UTC day.

## Rollback

- Code: revert the PR merge commit. Routes disappear; drafts already
  created remain ordinary drafts in the admin panel.
- Content: `POST …/rollback` per draft, or edit in the admin panel.
- Tables: dropping the three `agent_api_*` tables removes only agent
  history; do it only under a separate approved migration.

## Owner flow

1. Agent creates/updates a draft, validates, sends the preview link.
2. Owner reviews preview, supplies tested images if required.
3. Owner approves the exact `contentHash` (approval token).
4. Publish runs (publish token) inside the daily cadence.
5. Monitor indexing/impressions before raising the cadence. `[REVIEW]`
