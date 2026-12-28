import { buildBlogRssFeed, feedResponse } from '@/lib/blog-feed';

// force-dynamic: build ke waqt D1 binding nahi hota, is liye static/ISR
// generation purani Neon copy parhti hai (33 blogs, wedding gayab) aur wohi
// adhoora feed/sitemap cache mein jam jata hai. Runtime par har request
// D1 se tamam published blogs parhegi; CDN cache headers phir bhi 600s ke
// hain, is liye origin par bojh mehdood rahega.
export const dynamic = 'force-dynamic';

export async function GET() {
  const xml = await buildBlogRssFeed({
    title: 'AQPrompts Pinterest Feed',
    description: 'Pinterest-ready AQPrompts feed with blog posts and AI image prompts.',
    feedPath: '/pinterest-feed.xml',
  });

  return feedResponse(xml);
}
