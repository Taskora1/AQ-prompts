// Agent API service — business logic for the scoped /api/agent/* routes.
//
// Reuses the existing writers so agent drafts behave exactly like admin
// drafts: createBlogPost/updateBlogPost (blog-db.js, includes the
// empty-prompt/FAQ strip), validateAdminPromptInput + insertAdminPrompt/
// updateAdminPrompt (prompts-admin-db.js), uploadMcpImageFile
// (mcp-image-upload.js, Cloudinary + watermark), and the existing
// revalidation helpers. No admin cookie is read anywhere in this file,
// and there is deliberately no delete, no user/password, no category
// write, and no template/CSS surface.
//
// Publish is a separate gate: approve (approval-scope token, held by the
// owner, never by the SEO agent) records an approval bound to the exact
// content hash; publish (publish-scope token) re-validates, checks the
// approval + daily cadence limit, snapshots a version, then flips the
// status through the same writers and revalidates.

import { getAuthorProfileBySlug, toAuthorMeta } from './author-profiles-db.js';
import {
  AgentApiError,
  approvalGate,
  cleanText,
  contentHash,
  dateOnly,
  sanitizeAgentHtml,
  topicalLinkWarnings,
  validateAgentImage,
  validateBlogDraftInput,
  validatePromptDraftInput,
} from './agent-api-core.js';
import {
  consumeAgentApproval,
  getAgentVersion,
  getLatestAgentApproval,
  insertAgentApproval,
  insertAgentVersion,
  listAgentVersions,
} from './agent-api-db.js';
import { revalidatePromptContent } from './admin-prompt-revalidation.js';
import {
  createBlogPost,
  ensureBlogTable,
  getBlogPostBySlug,
  listBlogPostsForAdmin,
  updateBlogPost,
} from './blog-db.js';
import { revalidateBlogContent } from './blog-revalidation.js';
import { listCategories } from './categories-db.js';
import { getPgPool } from './db.js';
import { submitToIndexNow } from './indexnow.js';
import { uploadMcpImageFile } from './mcp-image-upload.js';
import { PROMPT_BASE_PATH, shouldNoIndexPrompt } from './prompt-constants.js';
import {
  getAdminPromptById,
  insertAdminPrompt,
  updateAdminPrompt,
  validateAdminPromptInput,
} from './prompts-admin-db.js';
import { clearPromptsCache } from './prompts-db.js';
import { SITE_URL } from './seo.js';

const APPROVAL_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_LINK_CHECKS = 20;

function fail(message, status = 400, code = 'VALIDATION_FAILED', fields = null) {
  throw new AgentApiError(message, { status, code, fields });
}

function validationFail(errors, warnings = []) {
  fail(errors.join(' '), 400, 'VALIDATION_FAILED', { errors, warnings });
}

// --- Live internal-link check --------------------------------------------------
// Only same-site paths are fetched (no SSRF surface): the path must return
// 200 on the canonical origin. Redirects are followed manually up to 3
// hops and must stay on-site. External links are never fetched.

export async function checkInternalLinksLive(internalLinks, { fetchImpl = fetch } = {}) {
  const unique = [...new Set(internalLinks)].slice(0, MAX_LINK_CHECKS);
  const results = [];
  for (const link of unique) {
    const path = String(link).split('#')[0] || '/';
    let url = `${SITE_URL}${path.startsWith('/') ? path : `/${path}`}`;
    let status = 0;
    let error = '';
    try {
      for (let hop = 0; hop < 4; hop += 1) {
        const response = await fetchImpl(url, {
          method: 'GET',
          redirect: 'manual',
          signal: AbortSignal.timeout(5000),
          headers: { 'user-agent': 'aqprompts-agent-api-link-check' },
        });
        status = response.status;
        if (status >= 300 && status < 400) {
          const location = response.headers.get('location') || '';
          const next = new URL(location, url);
          if (next.hostname !== 'www.aqprompts.com' && next.hostname !== 'aqprompts.com') {
            error = 'redirects off-site';
            break;
          }
          url = next.toString();
          continue;
        }
        break;
      }
    } catch {
      error = 'could not be reached';
    }
    results.push({ path, status, ok: status === 200 && !error, error });
  }
  return results;
}

async function assertInternalLinksLive(internalLinks) {
  const results = await checkInternalLinksLive(internalLinks);
  const broken = results.filter((result) => !result.ok);
  if (broken.length > 0) {
    validationFail(broken.map((result) => (
      `Internal link is not live (HTTP ${result.status || 'error'}${result.error ? `, ${result.error}` : ''}): ${result.path}`
    )));
  }
  return results;
}

// --- Blog ----------------------------------------------------------------------

function blogSnapshot(post) {
  return {
    title: post.title,
    slug: post.slug,
    excerpt: post.excerpt,
    contentHtml: post.contentHtml || post.content,
    category: post.category,
    tags: post.tags,
    seoTitle: post.seoTitle,
    seoDescription: post.seoDescription,
    featuredImage: post.featuredImage
      ? {
        url: post.featuredImage,
        alt: post.featuredImageAlt,
        label: post.meta?.agentApi?.featuredImageLabel || 'preview',
      }
      : null,
    ogImage: post.ogImage
      ? { url: post.ogImage, alt: post.ogImageAlt, label: post.meta?.agentApi?.featuredImageLabel || 'preview' }
      : null,
    faqs: post.faqs,
    status: post.status,
  };
}

export function blogContentHash(post) {
  const snapshot = blogSnapshot(post);
  return contentHash({
    title: snapshot.title,
    slug: snapshot.slug,
    excerpt: snapshot.excerpt,
    contentHtml: sanitizeAgentHtml(snapshot.contentHtml).html,
    category: snapshot.category,
    tags: snapshot.tags,
    seoTitle: snapshot.seoTitle,
    seoDescription: snapshot.seoDescription,
    featuredImage: snapshot.featuredImage,
    ogImage: snapshot.ogImage,
    faqs: snapshot.faqs,
  });
}

function projectBlog(post, { includeContent = true } = {}) {
  return {
    id: post.id,
    slug: post.slug,
    title: post.title,
    excerpt: post.excerpt,
    ...(includeContent ? { contentHtml: post.contentHtml || post.content } : {}),
    category: post.category,
    tags: post.tags,
    status: post.status,
    seoTitle: post.seoTitle,
    seoDescription: post.seoDescription,
    canonicalUrl: post.canonicalUrl,
    featuredImage: post.featuredImage
      ? {
        url: post.featuredImage,
        alt: post.featuredImageAlt,
        label: post.meta?.agentApi?.featuredImageLabel || 'preview',
        generationTested: post.meta?.agentApi?.featuredImageLabel === 'tested',
      }
      : null,
    ogImage: post.ogImage ? { url: post.ogImage, alt: post.ogImageAlt } : null,
    faqs: post.faqs,
    publishDate: post.publishDate,
    updatedAt: post.updatedAt,
    contentHash: blogContentHash(post),
    previewPath: `/api/agent/preview/blog/${post.slug}`,
  };
}

async function assertExistingBlogCategory(category) {
  const result = await getPgPool().query(
    `SELECT DISTINCT category FROM blog_posts
     WHERE category IS NOT NULL AND category <> ''`,
  );
  const existing = result.rows.map((row) => row.category);
  if (existing.length > 0 && !existing.includes(category)) {
    fail(
      `Blog category "${category}" does not exist yet. New categories are a [REVIEW] decision; use an existing category.`,
      400,
      'UNKNOWN_CATEGORY',
      { existingCategories: existing },
    );
  }
}

async function blogWritePayload(validated, existing) {
  const { data } = validated;
  let author = existing?.author || 'Abdul Qudoos';
  let authorMeta = existing?.authorMeta || null;
  if (data.authorSlug) {
    const profile = await getAuthorProfileBySlug(data.authorSlug);
    if (!profile) fail('The selected author profile does not exist.', 400, 'UNKNOWN_AUTHOR');
    author = profile.name;
    authorMeta = toAuthorMeta(profile);
  }
  const hash = contentHash({
    title: data.title,
    slug: data.slug,
    excerpt: data.excerpt,
    contentHtml: data.contentHtml,
    category: data.category,
    tags: data.tags,
    seoTitle: data.seoTitle,
    seoDescription: data.seoDescription,
    featuredImage: data.featuredImage
      ? { url: data.featuredImage, alt: data.featuredImageAlt, label: data.featuredImageLabel }
      : null,
    ogImage: data.ogImage ? { url: data.ogImage, alt: data.ogImageAlt, label: data.featuredImageLabel || 'preview' } : null,
    faqs: data.faqs,
  });
  return {
    payload: {
      slug: data.slug,
      title: data.title,
      excerpt: data.excerpt,
      content: data.content,
      contentHtml: data.contentHtml,
      contentText: data.contentText,
      featuredImage: data.featuredImage,
      featuredImageAlt: data.featuredImageAlt,
      author,
      authorMeta,
      category: data.category,
      tags: data.tags,
      status: 'draft',
      featured: existing?.featured || false,
      publishDate: existing?.publishDate || new Date().toISOString().slice(0, 10),
      readingTime: data.readingTime,
      seoTitle: data.seoTitle,
      seoDescription: data.seoDescription,
      canonicalUrl: existing?.canonicalUrl || '',
      ogImage: data.ogImage,
      ogImageAlt: data.ogImageAlt,
      faqs: data.faqs,
      toc: existing?.toc || [],
      meta: {
        ...(existing?.meta || {}),
        agentApi: {
          source: 'agent-api',
          featuredImageLabel: data.featuredImageLabel || '',
          generationTested: data.featuredImageLabel === 'tested',
          generationTestedDate: data.generationTestedDate || '',
          generationTestedTool: data.generationTestedTool || '',
          contentHash: hash,
          updatedAt: new Date().toISOString(),
        },
      },
      keywords: data.tags.join(', '),
    },
    hash,
  };
}

export async function listAgentBlogDrafts({ page = 1, pageSize = 30 } = {}) {
  await ensureBlogTable();
  const result = await listBlogPostsForAdmin({ page, pageSize, status: 'draft' });
  return {
    drafts: result.rows.map((post) => projectBlog(post, { includeContent: false })),
    total: result.total,
    page: result.page,
    pageSize: result.pageSize,
    categories: result.categories,
  };
}

export async function getAgentBlogPost(slug) {
  await ensureBlogTable();
  const post = await getBlogPostBySlug(slug);
  if (!post) fail('Blog post not found.', 404, 'NOT_FOUND');
  return projectBlog(post);
}

export async function createAgentBlogDraft(input) {
  await ensureBlogTable();
  const validated = validateBlogDraftInput(input);
  if (!validated.valid) validationFail(validated.errors, validated.warnings);
  const existing = await getBlogPostBySlug(validated.data.slug);
  if (existing) {
    fail('A blog post with this slug already exists. Update the draft instead; published pages cannot be edited through the agent API.', 409, 'SLUG_EXISTS');
  }
  await assertExistingBlogCategory(validated.data.category);
  const linkResults = await assertInternalLinksLive(validated.sanitized.internalLinks);
  const { payload, hash } = await blogWritePayload(validated, null);
  let created;
  try {
    created = await createBlogPost(payload);
  } catch (error) {
    if (error?.code === '23505') fail('A blog post with this slug already exists.', 409, 'SLUG_EXISTS');
    throw error;
  }
  const version = await insertAgentVersion({
    entityType: 'blog',
    entityKey: created.slug,
    contentHash: hash,
    snapshot: blogSnapshot({ ...payload, featuredImageAlt: payload.featuredImageAlt, meta: payload.meta }),
    reason: 'agent draft created',
  });
  return {
    post: projectBlog({ ...created, ...payload, id: created.id, status: 'draft' }),
    warnings: validated.warnings,
    linkResults,
    version,
    contentHash: hash,
  };
}

export async function updateAgentBlogDraft(slug, input) {
  await ensureBlogTable();
  const existing = await getBlogPostBySlug(slug);
  if (!existing) fail('Blog draft not found.', 404, 'NOT_FOUND');
  if (existing.status !== 'draft') {
    fail('Published blog pages cannot be edited through the agent API. [REVIEW] decision.', 409, 'PUBLISHED_LOCKED');
  }
  const validated = validateBlogDraftInput(input, { existing });
  if (!validated.valid) validationFail(validated.errors, validated.warnings);
  await assertExistingBlogCategory(validated.data.category);
  const linkResults = await assertInternalLinksLive(validated.sanitized.internalLinks);
  const { payload, hash } = await blogWritePayload(validated, existing);
  const version = await insertAgentVersion({
    entityType: 'blog',
    entityKey: slug,
    contentHash: blogContentHash(existing),
    snapshot: blogSnapshot(existing),
    reason: 'before agent draft update',
  });
  const updated = await updateBlogPost(slug, payload);
  if (!updated || updated.status !== 'draft') fail('Blog draft update was not persisted as draft.', 500, 'WRITE_FAILED');
  return {
    post: projectBlog({ ...existing, ...payload, id: existing.id, status: 'draft' }),
    warnings: validated.warnings,
    linkResults,
    version,
    contentHash: hash,
  };
}

// --- Prompts -------------------------------------------------------------------

function promptSnapshot(prompt) {
  return {
    title: prompt.title,
    prompt: prompt.prompt,
    slug: prompt.slug,
    status: prompt.status,
    primaryCategoryId: prompt.primaryCategoryId,
    categoryIds: prompt.categoryIds,
    tags: prompt.tags,
    intro: prompt.intro,
    useCase: prompt.useCase,
    uniqueFeature: prompt.uniqueFeature,
    bestUseCase: prompt.bestUseCase,
    metaTitle: prompt.metaTitle,
    metaDescription: prompt.metaDescription,
    ogImage: prompt.ogImage,
    relatedPromptIds: prompt.relatedPromptIds,
    recommendedAspectRatio: prompt.recommendedAspectRatio,
    aspectRatioReason: prompt.aspectRatioReason,
    reviewedAt: dateOnly(prompt.reviewedAt) || null,
    generationTested: Boolean(prompt.generationTested),
    generationTestedDate: dateOnly(prompt.generationTestedDate) || null,
    generationTestedTool: prompt.generationTestedTool,
    faqs: prompt.faqs,
    customizationTips: prompt.customizationTips,
    variations: prompt.variations,
    recommendedTool: prompt.recommendedTool,
    toolNote: prompt.toolNote,
    howToUse: prompt.howToUse,
    tools: prompt.tools,
    images: [...new Set([prompt.image, ...(prompt.images || [])].filter(Boolean))]
      .map((url, index) => ({
        url,
        alt: cleanText(prompt.imageAltTexts?.[String(index)] ?? prompt.imageAltTexts?.[index]),
        label: prompt.generationTested ? 'tested' : 'preview',
      })),
  };
}

export function promptContentHash(prompt) {
  return contentHash(promptSnapshot(prompt));
}

function projectPrompt(prompt) {
  const snapshot = promptSnapshot(prompt);
  return {
    id: Number(prompt.id),
    ...snapshot,
    category: prompt.category,
    categories: prompt.categories,
    updatedAt: prompt.updatedAt || '',
    contentHash: promptContentHash(prompt),
    previewPath: `/api/agent/preview/prompts/${prompt.id}`,
  };
}

async function recomputePromptNoindex(promptId, data) {
  const shouldNoindex = shouldNoIndexPrompt({
    slug: data.slug || '',
    title: data.title || '',
    prompt: data.prompt || '',
    tags: Array.isArray(data.tags) ? data.tags : [],
    image: data.image || '',
    images: Array.isArray(data.images) ? data.images : [],
    ogImage: data.ogImage || '',
    intro: data.intro || '',
  });
  await getPgPool().query(
    'UPDATE prompts SET should_noindex = $1 WHERE id = $2',
    [shouldNoindex, promptId],
  );
}

async function applyPromptMetaTitle(promptId, metaTitle) {
  if (metaTitle === undefined) return;
  await getPgPool().query(
    'UPDATE prompts SET meta_title = $1 WHERE id = $2',
    [metaTitle || null, promptId],
  );
}

function runAdminPromptValidation(data, promptId = null) {
  const validation = validateAdminPromptInput(data, { promptId });
  if (!validation.valid) {
    fail('Check the highlighted fields.', 400, 'VALIDATION_FAILED', { fields: validation.errors });
  }
  return validation.data;
}

export async function getAgentPrompt(id) {
  const prompt = await getAdminPromptById(id);
  if (!prompt) fail('Prompt not found.', 404, 'NOT_FOUND');
  return projectPrompt(prompt);
}

export async function createAgentPromptDraft(input) {
  const validated = validatePromptDraftInput(input);
  if (!validated.valid) validationFail(validated.errors, validated.warnings);
  const adminData = runAdminPromptValidation({ ...validated.data, status: 'draft' });
  let created;
  try {
    created = await insertAdminPrompt({ ...adminData, status: 'draft' });
  } catch (error) {
    if (error?.code === 'INVALID_CATEGORY_SELECTION') {
      fail('One or more selected categories do not exist. Categories are read-only through the agent API; use GET /api/agent/categories.', 400, 'INVALID_CATEGORY_SELECTION');
    }
    if (error?.code === '23505') fail('That slug is already in use.', 409, 'SLUG_EXISTS');
    throw error;
  }
  await applyPromptMetaTitle(created.id, validated.data.metaTitle);
  await recomputePromptNoindex(created.id, adminData);
  await clearPromptsCache();
  const prompt = await getAdminPromptById(created.id);
  const version = await insertAgentVersion({
    entityType: 'prompt',
    entityKey: String(created.id),
    contentHash: promptContentHash(prompt),
    snapshot: promptSnapshot(prompt),
    reason: 'agent draft created',
  });
  return { prompt: projectPrompt(prompt), warnings: validated.warnings, version, contentHash: promptContentHash(prompt) };
}

export async function updateAgentPromptDraft(id, input, { reason = 'before agent draft update' } = {}) {
  const existing = await getAdminPromptById(id);
  if (!existing) fail('Prompt draft not found.', 404, 'NOT_FOUND');
  if (existing.status !== 'draft') {
    fail('Published prompts cannot be edited through the agent API. [REVIEW] decision.', 409, 'PUBLISHED_LOCKED');
  }
  const validated = validatePromptDraftInput(input, { existing });
  if (!validated.valid) validationFail(validated.errors, validated.warnings);
  const adminData = runAdminPromptValidation({ ...validated.data, status: 'draft' }, id);
  const version = await insertAgentVersion({
    entityType: 'prompt',
    entityKey: String(id),
    contentHash: promptContentHash(existing),
    snapshot: promptSnapshot(existing),
    reason,
  });
  let updated;
  try {
    updated = await updateAdminPrompt(id, { ...adminData, status: 'draft' }, { existing, expectedStatus: 'draft' });
  } catch (error) {
    if (error?.code === 'INVALID_CATEGORY_SELECTION') {
      fail('One or more selected categories do not exist. Categories are read-only through the agent API.', 400, 'INVALID_CATEGORY_SELECTION');
    }
    if (error?.code === '23505') fail('That slug is already in use.', 409, 'SLUG_EXISTS');
    throw error;
  }
  if (!updated || updated.status !== 'draft') fail('Prompt draft update was not persisted as draft.', 500, 'WRITE_FAILED');
  await applyPromptMetaTitle(id, validated.data.metaTitle);
  await recomputePromptNoindex(id, adminData);
  await clearPromptsCache();
  const prompt = await getAdminPromptById(id);
  return { prompt: projectPrompt(prompt), warnings: validated.warnings, version, contentHash: promptContentHash(prompt) };
}

// Attach one already-uploaded image to a prompt draft. A preview image
// forces generationTested=false; a tested image needs date + tool.
export async function attachAgentPromptImage(id, input) {
  const existing = await getAdminPromptById(id);
  if (!existing) fail('Prompt draft not found.', 404, 'NOT_FOUND');
  if (existing.status !== 'draft') fail('Published prompts cannot be edited through the agent API. [REVIEW] decision.', 409, 'PUBLISHED_LOCKED');
  const checked = validateAgentImage(input, { field: 'image' });
  if (checked.errors.length > 0) validationFail(checked.errors);
  const current = promptSnapshot(existing).images;
  if (current.some((image) => image.url === checked.data.url)) {
    fail('That image is already attached to this prompt draft.', 409, 'IMAGE_EXISTS');
  }
  const images = [...current, checked.data];
  const generationTested = checked.data.label === 'tested'
    && !images.some((image) => image.label === 'preview');
  return updateAgentPromptDraft(id, {
    images,
    generationTested,
    generationTestedDate: input.generationTestedDate ?? existing.generationTestedDate,
    generationTestedTool: input.generationTestedTool ?? existing.generationTestedTool,
  }, { reason: 'before agent image attach' });
}

// --- Categories (read-only) ------------------------------------------------------

export async function listAgentCategories() {
  const categories = await listCategories({ libraryType: 'photo' });
  return categories.map((category) => ({
    id: category.id,
    name: category.name,
    slug: category.slug,
    publicRouteSlug: category.publicRouteSlug,
    promptCount: category.promptCount,
  }));
}

// --- Media upload ----------------------------------------------------------------
// Reuses the MCP Cloudinary upload (watermark applied at upload time).
// Alt + label are mandatory; a tested label needs date + tool recorded in
// the audit details by the route layer.

export async function uploadAgentMedia({ imageBase64, contentType, alt, label, generationTestedDate, generationTestedTool }) {
  const errors = [];
  if (!cleanText(alt)) errors.push('alt text is required for every uploaded image.');
  if (!['preview', 'tested'].includes(cleanText(label).toLowerCase())) {
    errors.push('label must be "preview" (generated preview, not tested) or "tested" (real tested result).');
  }
  if (cleanText(label).toLowerCase() === 'tested') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanText(generationTestedDate))) {
      errors.push('A tested image needs generationTestedDate (yyyy-mm-dd).');
    }
    if (!cleanText(generationTestedTool)) errors.push('A tested image needs generationTestedTool.');
  }
  if (errors.length > 0) validationFail(errors);
  const uploaded = await uploadMcpImageFile({ imageBase64, contentType });
  return {
    url: uploaded.url,
    publicId: uploaded.publicId,
    width: uploaded.width,
    height: uploaded.height,
    format: uploaded.format,
    alt: cleanText(alt),
    label: cleanText(label).toLowerCase(),
    generationTested: cleanText(label).toLowerCase() === 'tested',
    watermarked: true,
  };
}

// --- Validate (no save) ------------------------------------------------------------

export async function validateAgentDraft(input) {
  const type = cleanText(input?.type).toLowerCase();
  if (type === 'blog') {
    const validated = validateBlogDraftInput(input);
    const linkResults = validated.sanitized.internalLinks.length > 0
      ? await checkInternalLinksLive(validated.sanitized.internalLinks)
      : [];
    const broken = linkResults.filter((result) => !result.ok);
    return {
      type,
      valid: validated.valid && broken.length === 0,
      errors: [
        ...validated.errors,
        ...broken.map((result) => `Internal link is not live (HTTP ${result.status || 'error'}): ${result.path}`),
      ],
      warnings: validated.warnings,
      sanitizedHtml: validated.sanitized.html,
      promptBlocks: validated.sanitized.promptBlocks,
      faqItems: validated.sanitized.faqItems,
      internalLinks: validated.sanitized.internalLinks,
      externalLinks: validated.sanitized.externalLinks,
      linkResults,
    };
  }
  if (type === 'prompt') {
    const validated = validatePromptDraftInput(input);
    let adminErrors = {};
    if (validated.valid) {
      const admin = validateAdminPromptInput({ ...validated.data, status: 'draft' });
      adminErrors = admin.valid ? {} : admin.errors;
    }
    return {
      type,
      valid: validated.valid && Object.keys(adminErrors).length === 0,
      errors: validated.errors,
      warnings: validated.warnings,
      fields: adminErrors,
      generationTested: validated.data.generationTested,
      imageLabels: validated.data.imageLabels,
    };
  }
  fail('type must be "blog" or "prompt".', 400, 'VALIDATION_FAILED');
  return null;
}

// --- Preview data ------------------------------------------------------------------
// Signed-token check happens in the route layer; this returns the draft
// payload the owner reviews. Responses carry noindex + no-store headers.

export async function getBlogPreviewData(slug) {
  const post = await getAgentBlogPost(slug);
  return { kind: 'blog', noindex: true, post };
}

export async function getPromptPreviewData(id) {
  const prompt = await getAgentPrompt(id);
  return { kind: 'prompt', noindex: true, prompt };
}

export async function listDraftVersions(entityType, entityKey) {
  return listAgentVersions(entityType, entityKey);
}

// --- Rollback ------------------------------------------------------------------------
// Restores a prior snapshot into the DRAFT. The current draft is
// snapshotted first, so rollback itself is reversible. Published content
// can never be rolled back through this API.

export async function rollbackBlogDraft(slug, versionId) {
  const existing = await getBlogPostBySlug(slug);
  if (!existing) fail('Blog draft not found.', 404, 'NOT_FOUND');
  if (existing.status !== 'draft') fail('Published blog pages cannot be rolled back through the agent API. [REVIEW] decision.', 409, 'PUBLISHED_LOCKED');
  const version = await getAgentVersion('blog', slug, versionId);
  if (!version) fail('Version not found for this blog draft.', 404, 'VERSION_NOT_FOUND');
  const result = await updateAgentBlogDraft(slug, {
    ...version.snapshot,
    featuredImage: version.snapshot.featuredImage,
    ogImage: version.snapshot.ogImage,
  });
  return { ...result, rolledBackToVersion: version.versionNo };
}

export async function rollbackPromptDraft(id, versionId) {
  const existing = await getAdminPromptById(id);
  if (!existing) fail('Prompt draft not found.', 404, 'NOT_FOUND');
  if (existing.status !== 'draft') fail('Published prompts cannot be rolled back through the agent API. [REVIEW] decision.', 409, 'PUBLISHED_LOCKED');
  const version = await getAgentVersion('prompt', String(id), versionId);
  if (!version) fail('Version not found for this prompt draft.', 404, 'VERSION_NOT_FOUND');
  const result = await updateAgentPromptDraft(id, { ...version.snapshot }, { reason: 'before agent rollback' });
  return { ...result, rolledBackToVersion: version.versionNo };
}

// --- Approve / publish gate ----------------------------------------------------------
// approve* runs only with the approval-scope token (owner-held). The
// caller must send the exact contentHash they reviewed plus
// explicitUserApproval: true — an approval for stale content is refused.
// publish* runs only with the publish-scope token, re-validates the
// draft, checks the approval record + hash, and the route layer enforces
// the daily publish cadence before calling here.

function assertExplicitApproval(input, currentHash) {
  if (input?.explicitUserApproval !== true) {
    fail('explicitUserApproval: true is required. Approval is the owner\'s explicit decision, never the agent\'s. [REVIEW]', 400, 'APPROVAL_REQUIRED');
  }
  if (cleanText(input?.contentHash) !== currentHash) {
    fail('contentHash does not match the current draft. Review the current preview and approve that exact version. [REVIEW]', 409, 'APPROVAL_HASH_MISMATCH', { currentHash });
  }
  const note = cleanText(input?.approvalNote);
  if (note.length > 1000) fail('approvalNote is too long.', 400, 'VALIDATION_FAILED');
  return {
    approvedByLabel: cleanText(input?.approvedByLabel).slice(0, 80) || 'owner',
    approvalNote: note,
    expiresAt: new Date(Date.now() + APPROVAL_TTL_MS).toISOString(),
  };
}

export async function approveBlogDraft(slug, input) {
  const existing = await getBlogPostBySlug(slug);
  if (!existing) fail('Blog draft not found.', 404, 'NOT_FOUND');
  if (existing.status !== 'draft') fail('Only a draft can be approved for publish.', 409, 'NOT_DRAFT');
  const currentHash = blogContentHash(existing);
  const approvalInput = assertExplicitApproval(input, currentHash);
  const approval = await insertAgentApproval({
    entityType: 'blog',
    entityKey: slug,
    contentHash: currentHash,
    ...approvalInput,
  });
  return { approval, contentHash: currentHash, slug };
}

export async function approvePromptDraft(id, input) {
  const existing = await getAdminPromptById(id);
  if (!existing) fail('Prompt draft not found.', 404, 'NOT_FOUND');
  if (existing.status !== 'draft') fail('Only a draft can be approved for publish.', 409, 'NOT_DRAFT');
  const currentHash = promptContentHash(existing);
  const approvalInput = assertExplicitApproval(input, currentHash);
  const approval = await insertAgentApproval({
    entityType: 'prompt',
    entityKey: String(id),
    contentHash: currentHash,
    ...approvalInput,
  });
  return { approval, contentHash: currentHash, id: Number(id) };
}

async function assertApprovalUsable(entityType, entityKey, currentHash) {
  const approval = await getLatestAgentApproval(entityType, entityKey);
  const gate = approvalGate({ approval, currentHash });
  if (!gate.ok) fail(gate.reason, 403, 'APPROVAL_GATE');
  return approval;
}

export async function publishBlogDraft(slug) {
  const existing = await getBlogPostBySlug(slug);
  if (!existing) fail('Blog draft not found.', 404, 'NOT_FOUND');
  if (existing.status !== 'draft') fail('Only a draft can be published.', 409, 'NOT_DRAFT');

  // Full re-validation at the gate: markup, labels, SEO, live links.
  const validated = validateBlogDraftInput(blogSnapshot(existing), { existing });
  if (!validated.valid) validationFail(validated.errors, validated.warnings);
  if (existing.featuredImage && !cleanText(existing.featuredImageAlt)) {
    fail('Featured image alt text is required before publishing.', 400, 'VALIDATION_FAILED');
  }
  await assertInternalLinksLive(validated.sanitized.internalLinks);

  const currentHash = blogContentHash(existing);
  const approval = await assertApprovalUsable('blog', slug, currentHash);

  const version = await insertAgentVersion({
    entityType: 'blog',
    entityKey: slug,
    contentHash: currentHash,
    snapshot: blogSnapshot(existing),
    actorScope: 'publish',
    reason: 'before agent publish',
  });
  const { payload } = await blogWritePayload(validated, existing);
  const published = await updateBlogPost(slug, {
    ...payload,
    status: 'published',
    publishDate: new Date().toISOString().slice(0, 10),
  });
  if (!published || published.status !== 'published') fail('Blog publish was not persisted.', 500, 'WRITE_FAILED');
  await consumeAgentApproval(approval.id);
  revalidateBlogContent('publish', slug);
  submitToIndexNow([`${SITE_URL}/blog/${slug}`]).catch((error) => {
    console.error('IndexNow blog submission error:', error?.message || 'unknown');
  });
  return {
    slug,
    status: 'published',
    url: `${SITE_URL}/blog/${slug}`,
    approvalId: approval.id,
    version,
    contentHash: currentHash,
    warnings: validated.warnings,
  };
}

export async function publishPromptDraft(id) {
  const existing = await getAdminPromptById(id);
  if (!existing) fail('Prompt draft not found.', 404, 'NOT_FOUND');
  if (existing.status !== 'draft') fail('Only a draft can be published.', 409, 'NOT_DRAFT');

  const validated = validatePromptDraftInput(promptSnapshot(existing), { existing });
  if (!validated.valid) validationFail(validated.errors, validated.warnings);
  if (!existing.image) fail('A primary image is required before publishing.', 400, 'VALIDATION_FAILED');
  const adminData = runAdminPromptValidation({ ...validated.data, status: 'published' }, id);

  const currentHash = promptContentHash(existing);
  const approval = await assertApprovalUsable('prompt', String(id), currentHash);

  const version = await insertAgentVersion({
    entityType: 'prompt',
    entityKey: String(id),
    contentHash: currentHash,
    snapshot: promptSnapshot(existing),
    actorScope: 'publish',
    reason: 'before agent publish',
  });
  const updated = await updateAdminPrompt(
    id,
    { ...adminData, status: 'published' },
    { existing, expectedStatus: 'draft' },
  );
  if (!updated || updated.status !== 'published') fail('Prompt publish was not persisted.', 500, 'WRITE_FAILED');
  await applyPromptMetaTitle(id, validated.data.metaTitle);
  await recomputePromptNoindex(id, adminData);
  await consumeAgentApproval(approval.id);
  await clearPromptsCache();
  revalidatePromptContent({ previousPrompt: existing, nextPrompt: updated, mutation: 'update' });
  submitToIndexNow([`${SITE_URL}${PROMPT_BASE_PATH}/p/${updated.slug}`]).catch((error) => {
    console.error('IndexNow prompt submission error:', error?.message || 'unknown');
  });
  return {
    id: Number(id),
    slug: updated.slug,
    status: 'published',
    url: `${SITE_URL}${PROMPT_BASE_PATH}/p/${updated.slug}`,
    approvalId: approval.id,
    version,
    contentHash: currentHash,
    warnings: validated.warnings,
  };
}

// Topical warnings helper re-exported for the validate route/tests.
export { topicalLinkWarnings };
