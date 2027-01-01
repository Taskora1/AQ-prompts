import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

test('blog found and showing counts share one total including featured', async () => {
  const source = await readFile(new URL('../src/route-views/BlogPage.jsx', import.meta.url), 'utf8');
  assert.match(source, /displayedPostsCount = visiblePosts\.length \+ \(showFeaturedSection \? 1 : 0\)/);
  assert.match(source, /Showing \{displayedPostsCount\} of \{filteredPosts\.length\} articles/);
  assert.doesNotMatch(source, /Showing \{visiblePosts\.length\} of \{gridPosts\.length\}/);
});
