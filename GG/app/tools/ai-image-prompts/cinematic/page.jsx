import { PromptListingPage } from '@/components/prompts/PromptPages';
import { buildPromptCategoryMetadata } from '@/lib/metadata';
import { getSlimPromptsByCategory, PROMPT_CATEGORIES } from '@/lib/prompts';

export const dynamic = 'force-dynamic'; // runtime D1, build reads stale Neon

export function generateMetadata() {
  return buildPromptCategoryMetadata('cinematic');
}

export default async function Page() {
  const category = PROMPT_CATEGORIES.cinematic;
  return <PromptListingPage prompts={await getSlimPromptsByCategory(category.slug)} category={category} />;
}

