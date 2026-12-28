import { NextResponse } from 'next/server';

import { getPublishedBlogPostsForSitemap } from '@/lib/blog-db';
import {
  getPublishedPromptSitemapRows,
  getPromptUrl,
} from '@/lib/prompts';
import { buildImageSitemapXml } from '@/lib/image-sitemap-xml';
import { getSitemapImageUrls } from '@/lib/sitemap-image-urls';

// force-dynamic: build ke waqt D1 binding nahi hota, is liye static/ISR
// generation purani Neon copy parhti hai (33 blogs, wedding gayab) aur wohi
// adhoora feed/sitemap cache mein jam jata hai. Runtime par har request
// D1 se tamam published blogs parhegi; CDN cache headers phir bhi 600s ke
// hain, is liye origin par bojh mehdood rahega.
export const dynamic = 'force-dynamic';

const CANONICAL_ORIGIN = 'https://www.aqprompts.com';

export async function GET() {
  try {
    const [prompts, posts] = await Promise.all([
      getPublishedPromptSitemapRows(),
      getPublishedBlogPostsForSitemap(),
    ]);

    const pages = [
      ...prompts
        .filter((prompt) => prompt?.slug)
        .map((prompt) => ({
          url: `${CANONICAL_ORIGIN}${getPromptUrl(prompt)}`,
          images: getSitemapImageUrls(prompt.images, CANONICAL_ORIGIN),
        })),
      ...posts
        .filter((post) => post?.slug)
        .map((post) => ({
          url: `${CANONICAL_ORIGIN}/blog/${encodeURIComponent(post.slug)}`,
          images: getSitemapImageUrls(post.featuredImage, CANONICAL_ORIGIN),
        })),
    ];

    return new NextResponse(buildImageSitemapXml(pages), {
      status: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=3600, s-maxage=600, stale-while-revalidate=3600',
      },
    });
  } catch (error) {
    console.error('Image sitemap generation failed:', error);
    return NextResponse.json(
      { error: 'Failed to generate image sitemap.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
