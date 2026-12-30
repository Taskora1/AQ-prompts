import { PromptListingPage } from '@/components/prompts/PromptPages';
import { buildPromptCategoryMetadata } from '@/lib/metadata';
import { getSlimPromptsByCategory, PROMPT_CATEGORIES } from '@/lib/prompts';

const category = PROMPT_CATEGORIES.women;

export const revalidate = 3600;

export function generateMetadata() {
  return buildPromptCategoryMetadata('women');
}

export default async function Page() {
  return <PromptListingPage prompts={await getSlimPromptsByCategory(category.slug)} category={category} />;
}
