import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  approvalGate,
  faqBlockToHtml,
  promptBlockToHtml,
  rateLimitDecision,
  resolveAgentScope,
  resolveGenerationTested,
  sanitizeAgentHtml,
  signPreviewToken,
  titleCountMismatch,
  validateBlogDraftInput,
  validatePromptDraftInput,
  verifyPreviewToken,
} from '../src/lib/agent-api-core.js';

// Pure-rule tests for the scoped agent API. No database, no network:
// route/service layers reuse the existing blog/prompt writers, so the
// safety contract that must never regress lives in agent-api-core.js.

const CLOUDINARY = 'https://res.cloudinary.com/demo/image/upload/v1/aqprompts/test.jpg';

test('token scopes are separate and fail closed when unset', () => {
  const env = {
    AGENT_API_TOKEN: 'example-draft-token',
    AGENT_API_APPROVAL_TOKEN: 'example-approval-token',
    AGENT_API_PUBLISH_TOKEN: 'example-publish-token',
  };
  assert.equal(resolveAgentScope('example-draft-token', env), 'draft');
  assert.equal(resolveAgentScope('example-approval-token', env), 'approval');
  assert.equal(resolveAgentScope('example-publish-token', env), 'publish');
  assert.equal(resolveAgentScope('wrong', env), null);
  assert.equal(resolveAgentScope('', env), null);
  assert.equal(resolveAgentScope('example-draft-token', {}), null);
});

test('sanitizer keeps TipTap markup and strips script/handlers/iframe', () => {
  const { html, errors } = sanitizeAgentHtml(
    '<h2 style="text-align: center" onclick="evil()">Heading</h2>'
    + '<p>Text <strong>bold</strong> <em>italic</em> <u>under</u> <mark>hi</mark></p>'
    + '<script>alert(1)</script><iframe src="https://evil.example"></iframe>'
    + '<ul><li>One</li></ul><blockquote>Quote</blockquote>'
    + '<table><tbody><tr><td colspan="2">Cell</td></tr></tbody></table>',
  );
  assert.deepEqual(errors, []);
  assert.match(html, /<h2 style="text-align: center">Heading<\/h2>/);
  assert.match(html, /<strong>bold<\/strong>/);
  assert.doesNotMatch(html, /script|iframe|onclick/);
  assert.match(html, /<td colspan="2">Cell<\/td>/);
});

test('prompt and FAQ blocks round-trip in exact editor format', () => {
  const prompt = promptBlockToHtml({ title: 'Golden hour', text: 'Use <warm> light & soft shadows' });
  assert.equal(
    prompt,
    '<pre class="prompt-block" data-title="Golden hour"><code>Use &lt;warm&gt; light &amp; soft shadows</code></pre>',
  );
  const faq = faqBlockToHtml([{ question: 'Q?', answer: 'A.' }]);
  assert.equal(
    faq,
    '<div class="faq-block"><h2>Frequently Asked Questions</h2><h3>Q?</h3><p>A.</p></div>',
  );
  const result = sanitizeAgentHtml(`<p>Intro</p>${prompt}${faq}`);
  assert.deepEqual(result.errors, []);
  assert.equal(result.html, `<p>Intro</p>${prompt}${faq}`);
  assert.deepEqual(result.promptBlocks, [{ title: 'Golden hour', text: 'Use <warm> light & soft shadows' }]);
  assert.deepEqual(result.faqItems, [{ question: 'Q?', answer: 'A.' }]);
});

test('empty prompt block and second FAQ section are errors', () => {
  const empty = sanitizeAgentHtml('<pre class="prompt-block"><code>  </code></pre>');
  assert.ok(empty.errors.some((error) => /prompt block is empty/i.test(error)));
  const faq = faqBlockToHtml([{ question: 'Q?', answer: 'A.' }]);
  const twice = sanitizeAgentHtml(`${faq}${faq}`);
  assert.ok(twice.errors.some((error) => /Only one FAQ/.test(error)));
});

test('unsafe links and non-Cloudinary images are errors; internal links collected', () => {
  const bad = sanitizeAgentHtml(
    '<p><a href="javascript:alert(1)">x</a></p>'
    + '<img src="https://evil.example/x.jpg" alt="x">',
  );
  assert.ok(bad.errors.length >= 2);
  const good = sanitizeAgentHtml(
    `<p><a href="/blog/old-photo-prompts">internal</a> `
    + `<a href="https://example.com/page">external</a></p>`
    + `<img src="${CLOUDINARY}" alt="Preview image">`,
  );
  assert.deepEqual(good.errors, []);
  assert.deepEqual(good.internalLinks, ['/blog/old-photo-prompts']);
  assert.match(good.html, /rel="noopener noreferrer"/);
  const noAlt = sanitizeAgentHtml(`<img src="${CLOUDINARY}">`);
  assert.ok(noAlt.errors.some((error) => /alt text/.test(error)));
});

test('blog draft validation forces draft, locks slug/canonical, checks title count', () => {
  const base = {
    title: '2 Old Photo Prompts',
    slug: 'old-photo-prompts',
    excerpt: 'Restore old photos.',
    category: 'Creator Growth',
    tags: ['old photo'],
    contentHtml: '<p>Intro</p>'
      + promptBlockToHtml({ title: 'One', text: 'Restore this photo' })
      + promptBlockToHtml({ title: 'Two', text: 'Repair this photo' }),
  };
  assert.equal(validateBlogDraftInput(base).valid, true);
  assert.equal(validateBlogDraftInput({ ...base, status: 'published' }).valid, false);
  assert.ok(titleCountMismatch('12 Old Photo Prompts', 2));
  assert.equal(titleCountMismatch('2 Old Photo Prompts', 2), null);

  const existing = {
    slug: 'old-photo-prompts',
    title: base.title,
    contentHtml: base.contentHtml,
    category: 'Creator Growth',
    tags: [],
    canonicalUrl: 'https://www.aqprompts.com/blog/old-photo-prompts',
    meta: {},
  };
  const slugChange = validateBlogDraftInput({ slug: 'new-slug' }, { existing });
  assert.equal(slugChange.valid, false);
  const canonicalChange = validateBlogDraftInput(
    { canonicalUrl: 'https://www.aqprompts.com/blog/other' },
    { existing },
  );
  assert.equal(canonicalChange.valid, false);
});

test('preview label can never be generation-tested', () => {
  const preview = [{ url: CLOUDINARY, alt: 'Preview', label: 'preview' }];
  const gate = resolveGenerationTested({
    images: preview,
    requested: true,
    testedDate: '2026-12-21',
    testedTool: 'Example Tool',
  });
  assert.equal(gate.generationTested, false);
  assert.ok(gate.errors.length > 0);

  const tested = resolveGenerationTested({
    images: [{ url: CLOUDINARY, alt: 'Tested', label: 'tested' }],
    requested: true,
    testedDate: '2026-12-21',
    testedTool: 'Example Tool',
  });
  assert.deepEqual(tested, { errors: [], generationTested: true });
});

test('prompt draft validation: labels, alt, draft-only, slug lock', () => {
  const base = {
    title: 'Golden Hour Portrait Prompt',
    prompt: 'A detailed portrait prompt for golden hour light.',
    slug: 'golden-hour-portrait-prompt',
    primaryCategoryId: 1,
    categoryIds: [1],
    images: [{ url: CLOUDINARY, alt: 'Generated preview', label: 'preview' }],
    generationTested: false,
    metaDescription: 'Golden hour portrait prompt with preview image.',
  };
  const ok = validatePromptDraftInput(base);
  assert.equal(ok.valid, true);
  assert.equal(ok.data.status, 'draft');
  assert.equal(ok.data.generationTested, false);
  assert.equal(ok.data.imageAltTexts['0'], 'Generated preview');

  assert.equal(validatePromptDraftInput({ ...base, status: 'published' }).valid, false);
  assert.equal(
    validatePromptDraftInput({ ...base, images: [{ url: CLOUDINARY, alt: '', label: 'preview' }] }).valid,
    false,
  );
  assert.equal(
    validatePromptDraftInput({ ...base, generationTested: true }).valid,
    false,
  );
  const existing = { ...base, image: CLOUDINARY, images: [CLOUDINARY], imageAltTexts: { 0: 'Generated preview' }, generationTested: false };
  assert.equal(validatePromptDraftInput({ slug: 'other-slug' }, { existing }).valid, false);
});

test('approval gate binds to content hash and expiry', () => {
  const approval = {
    contentHash: 'abc',
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  };
  assert.equal(approvalGate({ approval, currentHash: 'abc' }).ok, true);
  assert.equal(approvalGate({ approval, currentHash: 'changed' }).ok, false);
  assert.equal(approvalGate({ approval: null, currentHash: 'abc' }).ok, false);
  assert.equal(
    approvalGate({
      approval: { contentHash: 'abc', expiresAt: new Date(Date.now() - 1000).toISOString() },
      currentHash: 'abc',
    }).ok,
    false,
  );
});

test('signed preview tokens verify, expire, and reject tampering', () => {
  const secret = 'example-preview-secret';
  const token = signPreviewToken({ kind: 'blog', key: 'old-photo', hash: 'abc' }, secret);
  const payload = verifyPreviewToken(token, secret);
  assert.equal(payload.kind, 'blog');
  assert.equal(payload.key, 'old-photo');
  assert.equal(verifyPreviewToken(`${token}x`, secret), null);
  assert.equal(verifyPreviewToken(token, 'other-secret'), null);
  const expired = signPreviewToken(
    { kind: 'blog', key: 'old-photo', hash: 'abc' },
    secret,
    { ttlSeconds: -10 },
  );
  assert.equal(verifyPreviewToken(expired, secret), null);
  assert.equal(signPreviewToken({ kind: 'blog', key: 'x' }, ''), null);
});

test('rate limit decision is a hard daily cap', () => {
  assert.deepEqual(rateLimitDecision({ count: 0, limit: 1 }), { allowed: true, count: 0, limit: 1 });
  assert.equal(rateLimitDecision({ count: 1, limit: 1 }).allowed, false);
  assert.equal(rateLimitDecision({ count: 0, limit: 0 }).allowed, false);
});
