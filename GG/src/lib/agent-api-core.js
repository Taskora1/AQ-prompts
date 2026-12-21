// Agent API core — pure validation/sanitization helpers for the scoped
// /api/agent/* routes. No database, no Next.js, no admin session: the
// route layer (agent-api-http.js) authenticates a bearer token, and the
// service layer (agent-api-service.js) does the database work through the
// existing blog/prompt functions. Keeping this file pure is deliberate —
// tests/agent-api-core.test.js exercises every rule here without a DB.
//
// Safety contract enforced here:
// - Blog markup is allowlist-sanitized to the TipTap editor's HTML shape
//   (headings, paragraphs, inline marks, lists, quote, link, image,
//   table, prompt block, FAQ block). Script/iframe/event handlers and
//   every other tag/attribute are removed or rejected.
// - Prompt blocks serialize exactly as the editor does:
//   <pre class="prompt-block" data-title="…"><code>…</code></pre>
// - FAQ blocks serialize exactly as faqItemsToHtml (blog-content.js):
//   <div class="faq-block"><h2>Frequently Asked Questions</h2>
//   <h3>Q</h3><p>A</p>…</div> — one FAQ section per post.
// - A "preview" image label always means generationTested=false. Only a
//   "tested" label with a tested date and tool may set it true.
// - Internal links are extracted for live/topical checks in the service
//   layer; unsafe hrefs and non-Cloudinary image URLs are errors here.

import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export const AGENT_API_VERSION = '1';

export const AGENT_SCOPES = ['draft', 'approval', 'publish'];

// Env var NAMES only. Values live in the deployment secret store and are
// never read into logs, audit rows, or responses.
export const AGENT_ENV_NAMES = {
  draft: 'AGENT_API_TOKEN',
  approval: 'AGENT_API_APPROVAL_TOKEN',
  publish: 'AGENT_API_PUBLISH_TOKEN',
  previewSecret: 'AGENT_API_PREVIEW_SECRET',
  dailyWriteLimit: 'AGENT_API_DAILY_WRITE_LIMIT',
  dailyUploadLimit: 'AGENT_API_DAILY_UPLOAD_LIMIT',
  dailyPublishLimit: 'AGENT_API_DAILY_PUBLISH_LIMIT',
};

export const AGENT_LIMITS = {
  title: 200,
  slug: 255,
  excerpt: 2000,
  html: 300_000,
  seoTitle: 500,
  seoDescription: 320,
  category: 120,
  tags: 30,
  tag: 100,
  promptBlockTitle: 200,
  promptBlockText: 20_000,
  promptBlocks: 60,
  faqItems: 20,
  faqQuestion: 300,
  faqAnswer: 5000,
  images: 12,
  altText: 500,
  approvalNote: 1000,
};

export class AgentApiError extends Error {
  constructor(message, { status = 400, code = 'AGENT_API_ERROR', fields = null } = {}) {
    super(message);
    this.name = 'AgentApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

// --- Token / signing helpers -------------------------------------------------

// Constant-time bearer comparison. Both sides are hashed first so the
// comparison never leaks length and timingSafeEqual always gets equal
// buffers. An unset env token means that scope is disabled (fail closed).
export function tokenMatches(provided, expected) {
  if (!provided || !expected) return false;
  const a = createHash('sha256').update(String(provided)).digest();
  const b = createHash('sha256').update(String(expected)).digest();
  return timingSafeEqual(a, b);
}

export function parseBearerToken(request) {
  const header = request.headers.get('authorization') || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

// Which scope (if any) a bearer token belongs to. Scopes are separate
// tokens on purpose: the draft token the SEO agent holds can never
// approve or publish, even if it leaks.
export function resolveAgentScope(token, env = process.env) {
  if (!token) return null;
  for (const scope of AGENT_SCOPES) {
    if (tokenMatches(token, env[AGENT_ENV_NAMES[scope]])) return scope;
  }
  return null;
}

export function configuredScopes(env = process.env) {
  return {
    draft: Boolean(env[AGENT_ENV_NAMES.draft]),
    approval: Boolean(env[AGENT_ENV_NAMES.approval]),
    publish: Boolean(env[AGENT_ENV_NAMES.publish]),
    preview: Boolean(env[AGENT_ENV_NAMES.previewSecret]),
  };
}

export function sha256Hex(value) {
  return createHash('sha256').update(String(value)).digest('hex');
}

// Stable content hash: approval records bind to this hash, so any edit
// after approval invalidates the approval automatically.
export function contentHash(payload) {
  return sha256Hex(JSON.stringify(payload));
}

function base64Url(buffer) {
  return buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Signed preview token: HMAC over a small JSON payload {kind,key,hash,exp}.
// The preview endpoint also sends X-Robots-Tag: noindex and no-store.
export function signPreviewToken(payload, secret, { ttlSeconds = 3600, now = Date.now() } = {}) {
  if (!secret) return null;
  const body = { ...payload, exp: Math.floor(now / 1000) + ttlSeconds };
  const encoded = base64Url(Buffer.from(JSON.stringify(body), 'utf8'));
  const signature = base64Url(createHmac('sha256', secret).update(encoded).digest());
  return `${encoded}.${signature}`;
}

export function verifyPreviewToken(token, secret, { now = Date.now() } = {}) {
  if (!token || !secret) return null;
  const [encoded, signature] = String(token).split('.');
  if (!encoded || !signature) return null;
  const expected = base64Url(createHmac('sha256', secret).update(encoded).digest());
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  let payload;
  try {
    payload = JSON.parse(Buffer.from(encoded.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
  } catch {
    return null;
  }
  if (!payload || typeof payload !== 'object') return null;
  if (!Number.isSafeInteger(payload.exp) || payload.exp < Math.floor(now / 1000)) return null;
  return payload;
}

// --- Text helpers ------------------------------------------------------------

export function cleanText(value) {
  return String(value ?? '').trim();
}

// DB timestamps arrive as "yyyy-mm-dd hh:mm:ss+00" or ISO strings; the
// prompt writers expect a plain yyyy-mm-dd date. Normalize, never guess.
export function dateOnly(value) {
  const match = cleanText(value).match(/^\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : '';
}

export function slugifyAgent(value = '') {
  return String(value)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, AGENT_LIMITS.slug);
}

export function isValidSlug(value) {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(String(value || ''))
    && String(value).length <= AGENT_LIMITS.slug;
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function decodeHtmlEntities(text) {
  return String(text ?? '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => safeCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => safeCodePoint(parseInt(dec, 10)))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&');
}

function safeCodePoint(code) {
  if (!Number.isSafeInteger(code) || code < 1 || code > 0x10ffff) return '';
  try {
    return String.fromCodePoint(code);
  } catch {
    return '';
  }
}

export function htmlToText(html = '') {
  return decodeHtmlEntities(String(html).replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

// Same image-host rule as prompts-admin-db isAllowedImageUrl: agent media
// must already be on Cloudinary (uploaded through the agent upload route,
// watermark included) or an existing Vercel Blob URL. Arbitrary hotlinks
// are rejected.
export function isAllowedAgentImageUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return false;
    return url.hostname.endsWith('.public.blob.vercel-storage.com')
      || (url.hostname === 'res.cloudinary.com' && url.pathname.includes('/image/upload/'));
  } catch {
    return false;
  }
}

// --- TipTap HTML sanitizer ---------------------------------------------------

const ALLOWED_TAGS = new Set([
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'strong', 'b', 'em', 'i', 'u',
  's', 'strike', 'mark', 'code', 'pre', 'blockquote', 'ul', 'ol', 'li',
  'a', 'img', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  'br', 'hr', 'span', 'div', 'figure', 'figcaption', 'sup', 'sub',
]);

// Removed together with their contents — never unwrapped.
const DROP_WITH_CONTENT = new Set([
  'script', 'style', 'iframe', 'object', 'embed', 'form', 'textarea',
  'select', 'button', 'input', 'svg', 'math', 'template', 'noscript',
  'title', 'head', 'link', 'meta', 'video', 'audio', 'source', 'canvas',
]);

const VOID_TAGS = new Set(['br', 'hr', 'img']);

const SAFE_COLOR = /^(#[0-9a-f]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+)\s*)?\)|[a-z]{3,20})$/i;

function safeStyle(style, allowedProps) {
  const kept = [];
  for (const declaration of String(style || '').split(';')) {
    const [rawProp, ...rest] = declaration.split(':');
    const prop = (rawProp || '').trim().toLowerCase();
    const value = rest.join(':').trim();
    if (!prop || !value || !allowedProps.includes(prop)) continue;
    if (/url\(|expression|javascript:|[<>{}]/.test(value)) continue;
    if ((prop === 'color' || prop === 'background-color') && !SAFE_COLOR.test(value)) continue;
    if (prop === 'text-align' && !/^(left|center|right|justify)$/.test(value)) continue;
    if ((prop === 'width' || prop === 'min-width') && !/^\d{1,4}(px|%)$/.test(value)) continue;
    kept.push(`${prop}: ${value}`);
  }
  return kept.join('; ');
}

function parseAttributes(rawAttrs) {
  const attrs = {};
  const pattern = /([a-zA-Z][a-zA-Z0-9-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'`=<>]+)))?/g;
  let match;
  while ((match = pattern.exec(rawAttrs || '')) !== null) {
    const name = match[1].toLowerCase();
    if (!(name in attrs)) {
      attrs[name] = decodeHtmlEntities(match[2] ?? match[3] ?? match[4] ?? '');
    }
  }
  return attrs;
}

function classifyHref(href) {
  const value = cleanText(href);
  if (!value) return { kind: 'invalid' };
  if (value.startsWith('#')) return { kind: 'anchor', value };
  if (value.startsWith('/') && !value.startsWith('//')) return { kind: 'internal', value };
  let url;
  try {
    url = new URL(value);
  } catch {
    return { kind: 'invalid' };
  }
  if (url.protocol === 'mailto:') return { kind: 'mailto', value };
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return { kind: 'invalid' };
  if (url.username || url.password) return { kind: 'invalid' };
  const host = url.hostname.toLowerCase();
  if (host === 'aqprompts.com' || host === 'www.aqprompts.com') {
    return { kind: 'internal', value: `${url.pathname}${url.search}${url.hash}` };
  }
  return { kind: 'external', value: url.toString() };
}

// Canonical prompt block — byte-for-byte the editor's renderHTML shape.
export function promptBlockToHtml({ title = '', text = '' } = {}) {
  return `<pre class="prompt-block" data-title="${escapeHtml(cleanText(title))}"><code>${escapeHtml(String(text).trim())}</code></pre>`;
}

// Canonical FAQ block — mirror of faqItemsToHtml in blog-content.js.
export function faqBlockToHtml(items = []) {
  const clean = (Array.isArray(items) ? items : [])
    .map((item) => ({
      question: cleanText(item?.question),
      answer: cleanText(item?.answer),
    }))
    .filter((item) => item.question && item.answer);
  if (clean.length === 0) return '';
  const pairs = clean
    .map((item) => `<h3>${escapeHtml(item.question)}</h3><p>${escapeHtml(item.answer)}</p>`)
    .join('');
  return `<div class="faq-block"><h2>Frequently Asked Questions</h2>${pairs}</div>`;
}

function parseFaqItems(blockHtml) {
  return [...String(blockHtml).matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>\s*((?:<p\b[^>]*>[\s\S]*?<\/p>\s*)+)/gi)]
    .map(([, question, answers]) => ({
      question: htmlToText(question),
      answer: htmlToText(answers),
    }))
    .filter((item) => item.question && item.answer);
}

const PROMPT_BLOCK_RE = /<pre\b([^>]*)>\s*<code\b[^>]*>([\s\S]*?)<\/code>\s*<\/pre>/gi;
const FAQ_BLOCK_RE = /<div\b[^>]*\bfaq-block\b[^>]*>[\s\S]*?<\/div>/gi;

// Sanitize one non-block segment. Prompt/FAQ blocks are extracted before
// this runs and re-inserted canonically, so their inner text is never
// mangled by the tag tokenizer.
function sanitizeSegment(html, report) {
  const out = [];
  const stack = [];
  let dropTag = null;
  let dropDepth = 0;
  const tokenPattern = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\/?[a-zA-Z][^>]*>|[^<]+|</g;
  let match;
  while ((match = tokenPattern.exec(html)) !== null) {
    const token = match[0];
    if (token.startsWith('<!--') || token.startsWith('<![CDATA[')) continue;
    if (!token.startsWith('<') || token === '<') {
      if (!dropTag) out.push(escapeHtml(decodeHtmlEntities(token)));
      continue;
    }
    const tagMatch = token.match(/^<(\/?)([a-zA-Z][a-zA-Z0-9-]*)([\s\S]*?)\/?>$/);
    if (!tagMatch) continue;
    const closing = tagMatch[1] === '/';
    const tag = tagMatch[2].toLowerCase();
    const attrs = parseAttributes(tagMatch[3]);

    if (dropTag) {
      if (tag === dropTag) {
        dropDepth += closing ? -1 : 1;
        if (dropDepth <= 0) dropTag = null;
      }
      continue;
    }
    if (DROP_WITH_CONTENT.has(tag)) {
      report.removedTags.push(tag);
      if (!closing && !VOID_TAGS.has(tag) && !token.endsWith('/>')) {
        dropTag = tag;
        dropDepth = 1;
      }
      continue;
    }
    if (!ALLOWED_TAGS.has(tag) || tag === 'div') {
      // Unwrap: keep inner content, drop the tag itself. The only div
      // that survives is the FAQ block, extracted before this pass.
      report.removedTags.push(tag);
      continue;
    }
    if (closing) {
      const index = stack.lastIndexOf(tag);
      if (index === -1) continue;
      while (stack.length > index) out.push(`</${stack.pop()}>`);
      continue;
    }

    const rendered = renderOpenTag(tag, attrs, report);
    if (rendered === null) continue; // rejected element (bad link/image)
    out.push(rendered);
    if (!VOID_TAGS.has(tag) && !token.endsWith('/>')) stack.push(tag);
    else if (!VOID_TAGS.has(tag)) out.push(`</${tag}>`);
  }
  while (stack.length > 0) out.push(`</${stack.pop()}>`);
  return out.join('');
}

function renderOpenTag(tag, attrs, report) {
  const parts = [tag];
  const add = (name, value) => parts.push(`${name}="${escapeHtml(value)}"`);

  if (tag === 'a') {
    const link = classifyHref(attrs.href);
    if (link.kind === 'invalid') {
      report.errors.push(`Unsafe or invalid link href: ${cleanText(attrs.href).slice(0, 120) || '(empty)'}`);
      return null;
    }
    if (link.kind === 'internal') report.internalLinks.push(link.value);
    if (link.kind === 'external') report.externalLinks.push(link.value);
    add('href', link.value);
    if (attrs.title) add('title', cleanText(attrs.title).slice(0, 200));
    if (link.kind === 'external') {
      add('rel', 'noopener noreferrer');
      if (attrs.target === '_blank') add('target', '_blank');
    }
    add('class', 'editor-link');
  } else if (tag === 'img') {
    const src = cleanText(attrs.src);
    if (!isAllowedAgentImageUrl(src)) {
      report.errors.push('Images in blog markup must be Cloudinary or existing Vercel Blob URLs. Upload through /api/agent/media/upload first.');
      return null;
    }
    const alt = cleanText(attrs.alt);
    if (!alt) report.errors.push('Every image in blog markup needs alt text.');
    if (alt.length > AGENT_LIMITS.altText) report.errors.push('Image alt text is too long.');
    add('src', src);
    add('alt', alt);
    if (attrs.title) add('title', cleanText(attrs.title).slice(0, 200));
    for (const dim of ['width', 'height']) {
      if (/^\d{1,5}$/.test(cleanText(attrs[dim]))) add(dim, cleanText(attrs[dim]));
    }
    add('loading', 'lazy');
    add('class', 'editor-image');
    report.images.push({ url: src, alt });
  } else if (tag === 'pre') {
    // Plain code block only — prompt blocks were extracted earlier.
    if (/\bprompt-block\b/.test(attrs.class || '')) {
      report.errors.push('Malformed prompt block: use <pre class="prompt-block" data-title="…"><code>prompt text</code></pre>.');
      return null;
    }
  } else if (tag === 'code') {
    const cls = cleanText(attrs.class);
    if (/^language-[a-z0-9-]+$/i.test(cls)) add('class', cls.toLowerCase());
  } else if (tag === 'span' || tag === 'mark') {
    const style = safeStyle(attrs.style, ['color', 'background-color']);
    if (style) add('style', style);
    if (tag === 'mark' && attrs['data-color'] && SAFE_COLOR.test(cleanText(attrs['data-color']))) {
      add('data-color', cleanText(attrs['data-color']));
    }
  } else if (tag === 'p' || /^h[1-6]$/.test(tag)) {
    const style = safeStyle(attrs.style, ['text-align']);
    if (style) add('style', style);
    if (/^h[1-6]$/.test(tag) && /^[a-z0-9][a-z0-9-_]*$/i.test(cleanText(attrs.id))) {
      add('id', cleanText(attrs.id));
    }
  } else if (tag === 'td' || tag === 'th') {
    for (const name of ['colspan', 'rowspan']) {
      const value = Number(attrs[name]);
      if (Number.isSafeInteger(value) && value >= 1 && value <= 20) add(name, String(value));
    }
    if (/^\d+(,\d+)*$/.test(cleanText(attrs.colwidth))) add('colwidth', cleanText(attrs.colwidth));
    const style = safeStyle(attrs.style, ['text-align', 'width', 'min-width']);
    if (style) add('style', style);
  } else if (tag === 'table') {
    const style = safeStyle(attrs.style, ['width', 'min-width']);
    if (style) add('style', style);
  } else if (tag === 'ol') {
    const start = Number(attrs.start);
    if (Number.isSafeInteger(start) && start >= 1 && start <= 999) add('start', String(start));
  }

  return `<${parts.join(' ')}>`;
}

// Full blog-markup pass: extract prompt/FAQ blocks, sanitize the rest to
// the TipTap allowlist, reassemble canonically, and report everything a
// reviewer needs (errors block saving; warnings do not).
export function sanitizeAgentHtml(inputHtml = '') {
  const source = String(inputHtml ?? '');
  const report = {
    errors: [],
    warnings: [],
    removedTags: [],
    internalLinks: [],
    externalLinks: [],
    images: [],
    promptBlocks: [],
    faqItems: [],
  };
  if (source.length > AGENT_LIMITS.html) {
    report.errors.push(`Blog markup must be ${AGENT_LIMITS.html.toLocaleString()} characters or fewer.`);
  }

  // Split out canonical blocks first, in document order.
  const segments = [];
  let cursor = 0;
  const blockPattern = new RegExp(`${PROMPT_BLOCK_RE.source}|${FAQ_BLOCK_RE.source}`, 'gi');
  let faqSections = 0;
  let match;
  while ((match = blockPattern.exec(source)) !== null) {
    const blockHtml = match[0];
    const isPrompt = /^<pre\b/i.test(blockHtml);
    const preAttrs = match[1] || '';
    if (isPrompt && !/\bprompt-block\b/i.test(preAttrs)) continue; // plain code block
    segments.push({ type: 'html', html: source.slice(cursor, match.index) });
    cursor = match.index + blockHtml.length;
    if (isPrompt) {
      const titleMatch = preAttrs.match(/data-title=["']([^"']*)["']/i);
      const title = titleMatch ? decodeHtmlEntities(titleMatch[1]).trim() : '';
      const text = decodeHtmlEntities(String(match[2] || '').replace(/<[^>]+>/g, '')).trim();
      if (!text) report.errors.push('A prompt block is empty. Write the prompt or remove the block.');
      if (title.length > AGENT_LIMITS.promptBlockTitle) report.errors.push('A prompt block title is too long.');
      if (text.length > AGENT_LIMITS.promptBlockText) report.errors.push('A prompt block is too long.');
      report.promptBlocks.push({ title, text });
      segments.push({ type: 'prompt', html: promptBlockToHtml({ title, text }) });
    } else {
      faqSections += 1;
      const items = parseFaqItems(blockHtml);
      if (items.length === 0) report.errors.push('The FAQ block has no valid question/answer pairs.');
      report.faqItems = items;
      segments.push({ type: 'faq', html: faqBlockToHtml(items) });
    }
  }
  segments.push({ type: 'html', html: source.slice(cursor) });

  if (report.promptBlocks.length > AGENT_LIMITS.promptBlocks) {
    report.errors.push(`Use no more than ${AGENT_LIMITS.promptBlocks} prompt blocks.`);
  }
  if (report.faqItems.length > AGENT_LIMITS.faqItems) {
    report.errors.push(`Use no more than ${AGENT_LIMITS.faqItems} FAQ entries.`);
  }
  for (const item of report.faqItems) {
    if (item.question.length > AGENT_LIMITS.faqQuestion) report.errors.push('An FAQ question is too long.');
    if (item.answer.length > AGENT_LIMITS.faqAnswer) report.errors.push('An FAQ answer is too long.');
  }

  const html = segments
    .map((segment) => (segment.type === 'html' ? sanitizeSegment(segment.html, report) : segment.html))
    .join('');

  // A plain <h2>Frequently Asked Questions</h2> section is the other FAQ
  // form the renderer understands; it still counts as the one FAQ section.
  const htmlWithoutFaqBlocks = html.replace(FAQ_BLOCK_RE, '');
  const plainFaqHeadings = [...htmlWithoutFaqBlocks.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)]
    .filter((heading) => /frequently asked questions/i.test(htmlToText(heading[1])));
  if (faqSections + plainFaqHeadings.length > 1) {
    report.errors.push('Only one FAQ section per post. Remove the extra FAQ section.');
  }
  if (faqSections === 0 && plainFaqHeadings.length === 1 && report.faqItems.length === 0) {
    report.faqItems = parseFaqItems(html.slice(html.search(/<h2\b[^>]*>[\s\S]*?frequently asked questions/i)));
  }

  const h1Count = (html.match(/<h1\b/gi) || []).length;
  if (h1Count > 1) report.warnings.push('Markup has more than one H1; the page title is already the H1.');
  if (report.removedTags.length > 0) {
    report.warnings.push(`Removed unsupported markup: ${[...new Set(report.removedTags)].join(', ')}.`);
  }
  report.internalLinks = [...new Set(report.internalLinks)];
  report.externalLinks = [...new Set(report.externalLinks)];

  return { html, ...report };
}

// A number in the title ("12 … Prompts") must match the real prompt-block
// count, so seasonal/extra prompts can never inflate the title.
export function titleCountMismatch(title, promptBlockCount) {
  const match = String(title || '').match(/\b(\d{1,3})\b[^.]{0,40}\bprompts?\b/i);
  if (!match) return null;
  const claimed = Number(match[1]);
  if (claimed === promptBlockCount) return null;
  return `Title claims ${claimed} prompts but markup has ${promptBlockCount} prompt blocks.`;
}

// Basic topical check: does the link path share a meaningful token with
// the draft's title/tags/category? Weak overlap is a warning for review,
// not a hard block — the live-status check is the hard gate.
const STOP_TOKENS = new Set(['the', 'and', 'for', 'with', 'your', 'you', 'prompt', 'prompts', 'image', 'photo', 'ai', 'blog', 'tools', 'best', 'free', 'guide', 'how', 'to', 'of', 'in', 'on', 'a', 'an']);

function tokensOf(value) {
  return new Set(
    String(value || '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((token) => token.length >= 3 && !STOP_TOKENS.has(token)),
  );
}

export function topicalLinkWarnings(internalLinks, { title = '', tags = [], category = '' } = {}) {
  const topicTokens = new Set([
    ...tokensOf(title),
    ...tokensOf(category),
    ...(Array.isArray(tags) ? tags.flatMap((tag) => [...tokensOf(tag)]) : []),
  ]);
  if (topicTokens.size === 0) return [];
  const warnings = [];
  for (const link of internalLinks) {
    const path = String(link).split(/[?#]/)[0];
    if (path === '/' || path === '/blog') continue;
    const linkTokens = tokensOf(path.replace(/\//g, ' '));
    const overlap = [...linkTokens].some((token) => topicTokens.has(token));
    if (!overlap) warnings.push(`Internal link may not be topical for this draft: ${path}`);
  }
  return warnings;
}

// --- Image label rules ---------------------------------------------------------

export const IMAGE_LABELS = ['preview', 'tested'];

// Normalize one agent image entry {url, alt, label}. Preview images are
// generated previews only — never tested results.
export function validateAgentImage(image, { field = 'image' } = {}) {
  const errors = [];
  const url = cleanText(image?.url);
  const alt = cleanText(image?.alt);
  const label = cleanText(image?.label).toLowerCase();
  if (!url || !isAllowedAgentImageUrl(url)) {
    errors.push(`${field}: image must be a Cloudinary or existing Vercel Blob URL. Upload through /api/agent/media/upload first.`);
  }
  if (!alt) errors.push(`${field}: alt text is required.`);
  if (alt.length > AGENT_LIMITS.altText) errors.push(`${field}: alt text is too long.`);
  if (!IMAGE_LABELS.includes(label)) {
    errors.push(`${field}: label must be "preview" (generated preview, not tested) or "tested" (real tested result).`);
  }
  return { errors, data: { url, alt, label } };
}

// The generationTested gate: true only when every attached image is
// labelled tested AND a tested date + tool are recorded. Any preview
// image forces false, whatever the caller asked for.
export function resolveGenerationTested({ images = [], requested = false, testedDate = '', testedTool = '' } = {}) {
  const errors = [];
  const hasPreview = images.some((image) => image.label === 'preview');
  const hasTested = images.some((image) => image.label === 'tested');
  if (requested && hasPreview) {
    errors.push('generationTested cannot be true while a preview-labelled image is attached. Preview images are not tested results.');
  }
  if (requested && !hasTested) {
    errors.push('generationTested=true needs at least one image labelled "tested".');
  }
  if (requested && !/^\d{4}-\d{2}-\d{2}$/.test(cleanText(testedDate))) {
    errors.push('generationTested=true needs generationTestedDate (yyyy-mm-dd).');
  }
  if (requested && !cleanText(testedTool)) {
    errors.push('generationTested=true needs generationTestedTool.');
  }
  return {
    errors,
    generationTested: Boolean(requested) && errors.length === 0 && !hasPreview,
  };
}

// --- Blog draft input ----------------------------------------------------------

function cleanTags(value) {
  const raw = Array.isArray(value) ? value : cleanText(value).split(',');
  return [...new Set(raw.map(cleanText).filter(Boolean))];
}

// Validate + normalize a blog draft create/update payload. `existing` is
// the current draft on update (fields fall back to it); slug and canonical
// are locked on update so a published URL can never move through this API.
export function validateBlogDraftInput(input = {}, { existing = null } = {}) {
  const errors = [];
  const warnings = [];
  const pick = (key, fallback = '') => (input[key] === undefined ? (existing?.[key] ?? fallback) : input[key]);

  if (input.status !== undefined && input.status !== 'draft') {
    errors.push('Agent blog writes are draft-only. Publishing needs the approval + publish gate.');
  }
  if (input.canonicalUrl !== undefined && cleanText(input.canonicalUrl) !== cleanText(existing?.canonicalUrl)) {
    errors.push('Canonical URL cannot be changed through the agent API. [REVIEW] decision.');
  }

  const title = cleanText(pick('title'));
  if (!title || title.length > AGENT_LIMITS.title) errors.push(`Title is required (${AGENT_LIMITS.title} characters or fewer).`);

  const rawSlug = cleanText(input.slug ?? existing?.slug ?? slugifyAgent(title));
  const slug = existing ? existing.slug : rawSlug;
  if (existing && input.slug !== undefined && cleanText(input.slug) !== existing.slug) {
    errors.push('Slug cannot be changed through the agent API. Slug changes need a redirect plan. [REVIEW] decision.');
  }
  if (!isValidSlug(slug)) errors.push('Slug must be lowercase letters, numbers, and hyphens only.');

  const excerpt = cleanText(pick('excerpt', pick('description')));
  if (excerpt.length > AGENT_LIMITS.excerpt) errors.push('Excerpt is too long.');

  const rawHtml = input.contentHtml ?? input.content ?? existing?.contentHtml ?? existing?.content ?? '';
  const sanitized = sanitizeAgentHtml(rawHtml);
  errors.push(...sanitized.errors);
  warnings.push(...sanitized.warnings);
  if (!htmlToText(sanitized.html)) errors.push('Blog markup content is required.');

  // FAQ field and in-markup FAQ block must agree; markup wins as the
  // canonical copy, the field is synced from it for schema use.
  let faqs = sanitized.faqItems;
  if (Array.isArray(input.faqs) && input.faqs.length > 0 && sanitized.faqItems.length === 0) {
    const block = faqBlockToHtml(input.faqs);
    if (!block) errors.push('faqs entries each need a question and an answer.');
    faqs = parseFaqItems(block);
    warnings.push('faqs were provided without an FAQ block in markup; add the FAQ block so questions are visible on the page.');
  }

  const category = cleanText(pick('category', 'Creator Growth'));
  if (!category || category.length > AGENT_LIMITS.category) errors.push('Category is required.');

  const tags = cleanTags(pick('tags', []));
  if (tags.length > AGENT_LIMITS.tags || tags.some((tag) => tag.length > AGENT_LIMITS.tag)) {
    errors.push(`Use no more than ${AGENT_LIMITS.tags} tags of ${AGENT_LIMITS.tag} characters or fewer.`);
  }

  const seoTitle = cleanText(pick('seoTitle', title)) || title;
  const seoDescription = cleanText(pick('seoDescription', pick('description', excerpt))) || excerpt;
  if (seoTitle.length > AGENT_LIMITS.seoTitle) errors.push('SEO title is too long.');
  if (seoDescription.length > AGENT_LIMITS.seoDescription) errors.push('SEO description must be 320 characters or fewer.');
  if (seoTitle.length > 60) warnings.push('SEO title is longer than 60 characters and may be truncated in search results.');
  if (seoDescription && seoDescription.length < 70) warnings.push('SEO description is short (under 70 characters).');
  if (!seoDescription) warnings.push('SEO description is empty.');

  const countError = titleCountMismatch(seoTitle, sanitized.promptBlocks.length)
    || titleCountMismatch(title, sanitized.promptBlocks.length);
  if (countError && sanitized.promptBlocks.length > 0) errors.push(countError);

  // Featured image: optional on a draft, but when present it needs alt +
  // an honest label. Tested label needs date + tool, same gate as prompts.
  let featuredImage = null;
  const featuredInput = input.featuredImage === undefined
    ? (existing?.featuredImage
      ? {
        url: existing.featuredImage,
        alt: existing.featuredImageAlt,
        label: existing.meta?.agentApi?.featuredImageLabel || 'preview',
      }
      : null)
    : (typeof input.featuredImage === 'string'
      ? { url: input.featuredImage, alt: input.featuredImageAlt, label: input.featuredImageLabel }
      : input.featuredImage);
  if (featuredInput && cleanText(featuredInput.url)) {
    const checked = validateAgentImage(featuredInput, { field: 'featuredImage' });
    errors.push(...checked.errors);
    featuredImage = checked.data;
    if (featuredImage.label === 'tested') {
      const gate = resolveGenerationTested({
        images: [featuredImage],
        requested: true,
        testedDate: input.generationTestedDate ?? existing?.meta?.agentApi?.generationTestedDate,
        testedTool: input.generationTestedTool ?? existing?.meta?.agentApi?.generationTestedTool,
      });
      errors.push(...gate.errors);
    }
  }

  let ogImage = featuredImage;
  if (input.ogImage !== undefined && cleanText(typeof input.ogImage === 'string' ? input.ogImage : input.ogImage?.url)) {
    const ogInput = typeof input.ogImage === 'string'
      ? { url: input.ogImage, alt: input.ogImageAlt, label: input.ogImageLabel || featuredImage?.label || 'preview' }
      : input.ogImage;
    const checked = validateAgentImage(ogInput, { field: 'ogImage' });
    errors.push(...checked.errors);
    ogImage = checked.data;
  } else if (existing?.ogImage && input.ogImage === undefined) {
    ogImage = { url: existing.ogImage, alt: existing.ogImageAlt, label: featuredImage?.label || 'preview' };
  }

  warnings.push(...topicalLinkWarnings(sanitized.internalLinks, { title, tags, category }));

  const readingTime = Math.max(1, Math.ceil(htmlToText(sanitized.html).split(/\s+/).filter(Boolean).length / 200));

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    sanitized,
    data: {
      title,
      slug,
      excerpt,
      content: sanitized.html,
      contentHtml: sanitized.html,
      contentText: htmlToText(sanitized.html),
      category,
      tags,
      seoTitle,
      seoDescription,
      featuredImage: featuredImage?.url || '',
      featuredImageAlt: featuredImage?.alt || '',
      featuredImageLabel: featuredImage?.label || '',
      ogImage: ogImage?.url || '',
      ogImageAlt: ogImage?.alt || '',
      faqs,
      readingTime,
      authorSlug: cleanText(input.authorSlug ?? existing?.authorSlug),
      generationTestedDate: cleanText(input.generationTestedDate ?? existing?.meta?.agentApi?.generationTestedDate),
      generationTestedTool: cleanText(input.generationTestedTool ?? existing?.meta?.agentApi?.generationTestedTool),
    },
  };
}

// --- Prompt draft input --------------------------------------------------------

// Pre-validation for image-prompt drafts. The existing
// validateAdminPromptInput (prompts-admin-db.js) still runs in the service
// layer as the final word on field limits; this layer adds the agent-only
// rules: draft-only, per-image alt + label, generationTested gate, slug
// lock on update, and no category creation (existing category IDs only).
export function validatePromptDraftInput(input = {}, { existing = null } = {}) {
  const errors = [];
  const warnings = [];

  if (input.status !== undefined && input.status !== 'draft') {
    errors.push('Agent prompt writes are draft-only. Publishing needs the approval + publish gate.');
  }
  if (existing && input.slug !== undefined && cleanText(input.slug) !== existing.slug) {
    errors.push('Slug cannot be changed through the agent API. [REVIEW] decision.');
  }

  const merged = { ...(existing || {}), ...input };
  const title = cleanText(merged.title);
  const prompt = cleanText(merged.prompt);
  if (title.length < 3) errors.push('Title must be at least 3 characters.');
  if (prompt.length < 10) errors.push('Prompt text must be at least 10 characters.');

  // Images arrive as [{url, alt, label}] from the agent. On update without
  // an images field, existing images keep their stored alt texts and are
  // treated as preview unless the stored prompt was generation-tested.
  let images = [];
  if (Array.isArray(input.images)) {
    images = input.images.map((image, index) => {
      const checked = validateAgentImage(
        typeof image === 'string' ? { url: image } : image,
        { field: `images[${index}]` },
      );
      errors.push(...checked.errors);
      return checked.data;
    });
  } else if (existing) {
    const urls = [...new Set([existing.image, ...(existing.images || [])].filter(Boolean))];
    images = urls.map((url, index) => ({
      url,
      alt: cleanText(existing.imageAltTexts?.[String(index)] ?? existing.imageAltTexts?.[index]),
      label: existing.generationTested ? 'tested' : 'preview',
    }));
    if (images.some((image) => !image.alt)) {
      warnings.push('An existing image has no alt text; add alt text before publishing.');
    }
  }
  if (images.length > AGENT_LIMITS.images) errors.push(`Use no more than ${AGENT_LIMITS.images} images.`);
  if (images.length === 0) warnings.push('Draft has no image yet; an image with alt text is required before publishing.');

  const requestedTested = input.generationTested === undefined
    ? Boolean(existing?.generationTested) && !images.some((image) => image.label === 'preview')
    : Boolean(input.generationTested);
  const gate = resolveGenerationTested({
    images,
    requested: requestedTested,
    testedDate: dateOnly(input.generationTestedDate ?? existing?.generationTestedDate),
    testedTool: input.generationTestedTool ?? existing?.generationTestedTool,
  });
  errors.push(...gate.errors);

  const metaTitle = cleanText(merged.metaTitle ?? merged.seoTitle);
  const metaDescription = cleanText(merged.metaDescription ?? merged.seoDescription);
  if (metaTitle.length > AGENT_LIMITS.seoTitle) errors.push('SEO title (metaTitle) is too long.');
  if (metaDescription.length > AGENT_LIMITS.seoDescription) errors.push('Meta description must be 320 characters or fewer.');
  if (!metaDescription) warnings.push('Meta description is empty.');

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    data: {
      ...merged,
      title,
      prompt,
      slug: existing ? existing.slug : slugifyAgent(input.slug || title),
      status: 'draft',
      image: images[0]?.url || '',
      images: images.map((image) => image.url),
      imageLabels: images.map((image) => image.label),
      imageAltTexts: Object.fromEntries(images.map((image, index) => [String(index), image.alt])),
      generationTested: gate.generationTested,
      generationTestedDate: gate.generationTested
        ? dateOnly(input.generationTestedDate ?? existing?.generationTestedDate)
        : null,
      reviewedAt: dateOnly(merged.reviewedAt) || null,
      generationTestedTool: gate.generationTested
        ? cleanText(input.generationTestedTool ?? existing?.generationTestedTool)
        : '',
      metaTitle,
      metaDescription,
    },
  };
}

// --- Approval / rate-limit decisions (pure) ------------------------------------

// An approval is usable only when it exists, is unexpired, and its content
// hash still matches the draft being published. Any edit after approval
// changes the hash and the publish gate closes again.
export function approvalGate({ approval, currentHash, now = Date.now() } = {}) {
  if (!approval) return { ok: false, reason: 'No user approval record exists for this draft. [REVIEW] explicit approval required before publish.' };
  if (approval.contentHash !== currentHash) {
    return { ok: false, reason: 'Draft changed after approval. A fresh user approval is required. [REVIEW]' };
  }
  const expiresAt = Date.parse(approval.expiresAt || '');
  if (!Number.isFinite(expiresAt) || expiresAt < now) {
    return { ok: false, reason: 'User approval has expired. A fresh user approval is required. [REVIEW]' };
  }
  return { ok: true, reason: '' };
}

export function rateLimitDecision({ count, limit }) {
  const safeLimit = Number.isSafeInteger(limit) && limit > 0 ? limit : 0;
  return { allowed: safeLimit > 0 && count < safeLimit, count, limit: safeLimit };
}

export function envLimit(env, name, fallback) {
  const value = Number(env?.[name]);
  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
}
