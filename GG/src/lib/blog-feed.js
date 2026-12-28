import { getPublishedBlogPostsForFeed } from '@/lib/blog-db';
import { getPromptFeedRows, getPromptUrl } from '@/lib/prompts';

const SITE_URL = process.env.SITE_URL || 'https://www.aqprompts.com';

function absoluteUrl(path = '') {
  const value = String(path || '').trim();
  if (!value) return SITE_URL;
  if (/^https?:\/\//i.test(value)) return value;
  return `${SITE_URL}${value.startsWith('/') ? value : `/${value}`}`;
}

function escapeXml(value = '') {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function normalizeDate(value = '') {
  const input = String(value || '').trim();
  if (!input) return null;

  const parsed = new Date(input);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed;
}


function imageMimeType(url = '') {
  const clean = String(url || '').split(/[?#]/)[0].toLowerCase();
  if (clean.endsWith('.png')) return 'image/png';
  if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return 'image/jpeg';
  if (clean.endsWith('.gif')) return 'image/gif';
  if (clean.endsWith('.avif')) return 'image/avif';
  return 'image/webp';
}

function decodeHtml(value = '') {
  return String(value || '')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
}

function stripTags(value = '') {
  return decodeHtml(String(value || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function attr(tag, name) {
  const match = String(tag || '').match(new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'));
  return decodeHtml(match?.[1] || match?.[2] || '');
}

// Har blog image ka alag Pinterest pin: heading title + alt text ke saath.
function extractContentImages(html = '') {
  const images = [];
  const seen = new Set();
  let heading = '';
  const tokenRe = /<h[23][^>]*>([\s\S]*?)<\/h[23]>|<img\b[^>]*>/gi;
  let match;
  while ((match = tokenRe.exec(String(html || ''))) !== null) {
    if (match[1] !== undefined) { heading = stripTags(match[1]); continue; }
    const src = attr(match[0], 'src');
    if (!src || seen.has(src)) continue;
    seen.add(src);
    images.push({ src, alt: attr(match[0], 'alt'), heading });
  }
  return images;
}

function pinGuid(url, image, index) {
  const name = String(image || '').split(/[?#]/)[0].split('/').filter(Boolean).pop() || `image-${index + 1}`;
  return `${url}#pin-${index + 1}-${name}`;
}

// Feed date: publish_date purani ho sakti hai (post aaj publish, date pehle ki).
// Pinterest/RSS naya item pubDate se pehchanta hai, is liye jo date baad ki ho
// (publish ya last update) wahi feed date banti hai, warna purana-date wala
// naya post feed mein neeche dab jata hai.
function postFeedDate(post) {
  const dates = [post?.publishDate || post?.date, post?.updatedAt]
    .map((value) => normalizeDate(value)?.getTime() || 0)
    .filter(Boolean);
  return dates.length ? new Date(Math.max(...dates)) : null;
}

export async function getNewBlogFeedPosts() {
  // RSS feed only uses title/slug/dates — slim query avoids content/content_html/content_text
  const posts = await getPublishedBlogPostsForFeed();

  return posts
    .filter((post) => post?.slug)
    .sort((a, b) => {
      const dateA = postFeedDate(a)?.getTime() || 0;
      const dateB = postFeedDate(b)?.getTime() || 0;
      return dateB - dateA;
    });
}

async function getPromptFeedItems() {
  const prompts = await getPromptFeedRows();
  return prompts
    .filter((prompt) => prompt?.title && prompt?.slug)
    .map((prompt) => ({
      title: prompt.title,
      url: absoluteUrl(getPromptUrl(prompt)),
      description: prompt.intro || prompt.prompt || '',
      category: prompt.category || prompt.useCase || 'AI Prompts',
      tags: Array.isArray(prompt.tags) ? prompt.tags : [],
      image: prompt.image || '/og-cover.webp',
      pubDate: normalizeDate(prompt.updatedAt) || new Date(),
      guid: absoluteUrl(getPromptUrl(prompt)),
    }));
}

async function getBlogFeedItems() {
  const posts = await getNewBlogFeedPosts();
  const items = [];
  for (const post of posts) {
    const url = absoluteUrl(`/blog/${post.slug}`);
    const pubDate = postFeedDate(post) || new Date();
    const base = {
      url,
      category: post.category || 'AI Prompts',
      tags: Array.isArray(post.tags) ? post.tags : [],
      pubDate,
    };
    const seen = new Set();
    const pins = [];
    if (post.featuredImage) {
      pins.push({ src: post.featuredImage, alt: post.featuredImageAlt || post.title, heading: post.title });
    }
    for (const img of extractContentImages(post.contentHtml || post.content || '')) pins.push(img);
    if (!pins.length) pins.push({ src: '/og-cover.webp', alt: post.title, heading: post.title });
    pins.forEach((pin, index) => {
      const imageUrl = absoluteUrl(pin.src);
      if (seen.has(imageUrl)) return;
      seen.add(imageUrl);
      items.push({
        ...base,
        title: pin.heading && pin.heading !== post.title ? `${pin.heading} | ${post.title}` : post.title,
        description: pin.alt || post.excerpt || post.seoDescription || post.description || '',
        image: pin.src,
        alt: pin.alt || '',
        guid: pinGuid(url, pin.src, index),
      });
    });
  }
  return items;
}

export async function buildBlogRssFeed({ title, description, feedPath = '/feed.xml' }) {
  const feedItems = [...(await getBlogFeedItems()), ...(await getPromptFeedItems())].sort(
    (a, b) => b.pubDate.getTime() - a.pubDate.getTime()
  );
  const buildDate = new Date().toUTCString();
  const items = feedItems
    .map((item) => {
      const imageUrl = absoluteUrl(item.image);

      return `<item>
  <title>${escapeXml(item.title)}</title>
  <link>${escapeXml(item.url)}</link>
  <description>${escapeXml(item.description)}</description>
  <category>${escapeXml(item.category)}</category>
  ${item.tags.map((tag) => `<category>${escapeXml(tag)}</category>`).join('\n  ')}
  <enclosure url="${escapeXml(imageUrl)}" type="${imageMimeType(imageUrl)}" />
  <media:content url="${escapeXml(imageUrl)}" type="${imageMimeType(imageUrl)}" medium="image" />
  ${item.alt ? `<media:title>${escapeXml(item.alt)}</media:title>` : ''}
  <media:thumbnail url="${escapeXml(imageUrl)}" />
  <pubDate>${item.pubDate.toUTCString()}</pubDate>
  <guid isPermaLink="false">${escapeXml(item.guid || item.url)}</guid>
</item>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/">
<channel>
  <title>${escapeXml(title)}</title>
  <link>${escapeXml(SITE_URL)}</link>
  <description>${escapeXml(description)}</description>
  <language>en-us</language>
  <lastBuildDate>${buildDate}</lastBuildDate>
  <generator>AQPrompts</generator>
  <ttl>60</ttl>
  <atom:link xmlns:atom="http://www.w3.org/2005/Atom" href="${escapeXml(absoluteUrl(feedPath))}" rel="self" type="application/rss+xml" />
${items}
</channel>
</rss>
`;
}

export function feedResponse(xml) {
  return new Response(xml, {
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=300, stale-while-revalidate=1800',
      'CDN-Cache-Control': 'public, s-maxage=600, stale-while-revalidate=1800',
    },
  });
}
