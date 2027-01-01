'use client';

import React, { useDeferredValue, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Search, ArrowUp, Grid, List } from 'lucide-react';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Card, CardTitle } from '../components/ui/card';
import Header from '../components/Header';
import Footer from '../components/Footer';
import ResponsiveImage from '../components/ResponsiveImage';
import NewsletterSignup from '../components/NewsletterSignup';
import useScrollReveal from '../hooks/use-scroll-reveal';

// Category used for filter/search.
function getDisplayCategory(post) {
  const category = String(post?.category || '').trim();
  return category || 'AI Prompts';
}

// Fixed back-to-top control: appears once the list has been scrolled, so
// the footer is reachable on a 34-article page without scrolling all the
// way back up. Bottom-right is free — the WhatsApp button sits mid-right.
function BackToTopButton() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const onScroll = () => setVisible(window.scrollY > 600);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  if (!visible) return null;

  return (
    <button
      type="button"
      onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
      aria-label="Back to top"
      className="fixed bottom-6 right-4 z-50 inline-flex h-11 w-11 items-center justify-center rounded-full bg-primary text-white shadow-lg transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:right-6"
    >
      <ArrowUp className="h-5 w-5" aria-hidden="true" />
    </button>
  );
}

const PAGE_SIZE = 12;

const BlogPage = ({ initialPosts = [] }) => {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const [searchQuery, setSearchQuery] = useState(() => searchParams.get('search') || '');
  const [selectedCategory, setSelectedCategory] = useState(
    () => searchParams.get('category') || 'All'
  );
  const [viewMode, setViewMode] = useState('grid');
  // Load-more paging for the long list: show the first page, then reveal
  // more on demand instead of rendering all 34 cards at once.
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const posts = initialPosts;
  const loading = false;

  const scrollRevealRef = useScrollReveal();

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(posts.map((p) => getDisplayCategory(p))))],
    [posts]
  );

  // A new search or category resets paging to the first page.
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [selectedCategory, deferredSearchQuery]);

  useEffect(() => {
    const nextParams = new URLSearchParams(searchParams);

    if (searchQuery.trim()) {
      nextParams.set('search', searchQuery.trim());
    } else {
      nextParams.delete('search');
    }

    if (selectedCategory && selectedCategory !== 'All') {
      nextParams.set('category', selectedCategory);
    } else {
      nextParams.delete('category');
    }

    if (nextParams.toString() !== searchParams.toString()) {
      const query = nextParams.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    }
  }, [pathname, router, searchParams, searchQuery, selectedCategory]);

  const filteredPosts = useMemo(() => {
    return posts.filter((post) => {
      const matchCategory = selectedCategory === 'All' || getDisplayCategory(post) === selectedCategory;
      const q = deferredSearchQuery.toLowerCase().trim();
      const matchSearch =
        !q ||
        post.title.toLowerCase().includes(q) ||
        (post.excerpt || '').toLowerCase().includes(q) ||
        getDisplayCategory(post).toLowerCase().includes(q) ||
        (Array.isArray(post.tags) ? post.tags.join(' ').toLowerCase() : '').includes(q);

      return matchCategory && matchSearch;
    });
  }, [deferredSearchQuery, posts, selectedCategory]);

  const featuredPost = filteredPosts[0];
  const showFeaturedSection =
    selectedCategory === 'All' && !deferredSearchQuery.trim() && filteredPosts.length > 0;
  // The featured post is shown in its own Featured section above; exclude it
  // from the All Articles grid/list so it is not duplicated.
  const gridPosts = showFeaturedSection ? filteredPosts.slice(1) : filteredPosts;
  // Only the first page of the list is rendered; the rest loads on demand.
  const visiblePosts = gridPosts.slice(0, visibleCount);
  const hasMorePosts = visibleCount < gridPosts.length;
  // One count source for both labels: the featured post is part of
  // filteredPosts, so include it in the shown count too. Otherwise the
  // header says 48 found while the footer says "of 47".
  const displayedPostsCount = visiblePosts.length + (showFeaturedSection ? 1 : 0);
  return (
    <>

      <div className="min-h-screen text-[var(--text-primary)]">
        <Header />

        <main id="main-content">
          {/* Page Hero */}
          <section className="relative bg-white pt-8 sm:pt-10 pb-4 sm:pb-6 dark:bg-[#0a0a0f]">
            <div className="container mx-auto px-4 sm:px-6 lg:px-8">
              <div className="text-center max-w-3xl mx-auto">
                <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-[var(--text-primary)] mb-4 sm:mb-6">
                  AQPrompts Blog
                </h1>
                <p className="text-lg sm:text-xl text-[var(--text-secondary)] mb-6 sm:mb-8 leading-relaxed">
                  Expert strategies, proven tips, and actionable insights to accelerate your social media growth
                </p>
                
                {/* Search and Filter */}
                <div className="flex flex-col sm:flex-row gap-4 max-w-2xl mx-auto mb-8">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-[var(--text-secondary)] w-5 h-5" />
                    <Input
                      type="text"
                      placeholder="Search articles..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-10 h-12 rounded-full border-[#e5e7eb] bg-[#f9fafb] text-[#111118] focus:border-primary dark:border-white/10 dark:bg-[#111118] dark:text-white"
                    />
                  </div>
                  <div className="flex gap-2" role="group" aria-label="View mode selection">
                    <Button
                      variant={viewMode === 'grid' ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => setViewMode('grid')}
                      className="rounded-full"
                      aria-label="Grid view"
                      aria-pressed={viewMode === 'grid'}
                    >
                      <Grid className="w-4 h-4" aria-hidden="true" />
                    </Button>
                    <Button
                      variant={viewMode === 'list' ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => setViewMode('list')}
                      className="rounded-full"
                      aria-label="List view"
                      aria-pressed={viewMode === 'list'}
                    >
                      <List className="w-4 h-4" aria-hidden="true" />
                    </Button>
                  </div>
                </div>

                {/* Category Filter */}
                <div className="flex flex-wrap justify-center gap-2">
                  {categories.map((category) => (
                    <Button
                      key={category}
                      variant={selectedCategory === category ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => setSelectedCategory(category)}
                      className="rounded-full"
                    >
                      {category}
                    </Button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* Featured Post */}
          {showFeaturedSection && featuredPost && (
            <section className="pt-2 sm:pt-4 pb-8 sm:pb-10">
              <div className="container mx-auto px-4 sm:px-6 lg:px-8">
                <div className="text-center mb-4 sm:mb-6">
                  <h2 className="reveal text-2xl sm:text-3xl font-bold text-[var(--text-primary)] mb-2">Featured Article</h2>
                <div className="section-divider" />
                </div>
                <Link href={`/blog/${featuredPost.slug}`} aria-label={featuredPost.title} className="block max-w-2xl mx-auto">
                <Card className="reveal-card card-premium overflow-hidden hover:shadow-2xl transition-all duration-300 hover:scale-[1.01] group">
                  <div>
                    <div className="w-full">
                      <ResponsiveImage
                        src={featuredPost.image || featuredPost.coverImage || featuredPost.featuredImage || '/images/prompts/cinematic-sunset-beach-portrait.webp'}
                        alt={featuredPost.featuredImageAltText || featuredPost.title}
                        className="w-full"
                        priority
                        fetchPriority="high"
                        preserveAspect
                        responsiveCloudinary
                        disableHoverZoom
                        sizes="(min-width: 768px) 672px, 100vw"
                      />
                    </div>
                    <div className="p-3 text-center">
                      <CardTitle className="text-[15px] leading-snug line-clamp-2 group-hover:text-primary transition-colors">
                        {featuredPost.title}
                      </CardTitle>
                    </div>
                  </div>
                </Card>
                </Link>
              </div>
            </section>
          )}

          {/* Blog Posts Grid/List */}
          <section className="py-8 sm:py-10 bg-[var(--bg-secondary)]">
            <div className="container mx-auto px-4 sm:px-6 lg:px-8">
              <div className="text-center mb-6 sm:mb-8">
                <h2 className="reveal text-2xl sm:text-3xl font-bold text-[var(--text-primary)] mb-4">
                  {selectedCategory === 'All' ? 'All Articles' : `${selectedCategory} Articles`}
                  {searchQuery && ` matching "${searchQuery}"`}
                </h2>
                <div className="section-divider" />
                <p className="text-[var(--text-secondary)]">
                  {filteredPosts.length} {filteredPosts.length === 1 ? 'article' : 'articles'} found
                </p>
              </div>

              {loading ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5 sm:gap-4">
                  {Array.from({ length: 9 }).map((_, index) => (
                    <Card key={`skeleton-${index}`} className="overflow-hidden">
                      <div className="aspect-video w-full bg-[#f9fafb] dark:bg-[#111118] animate-pulse" />
                      <div className="p-3">
                        <div className="h-4 bg-[#e5e7eb] dark:bg-[#1a1a2e] rounded mb-2 w-3/4" />
                        <div className="h-4 bg-[#e5e7eb] dark:bg-[#1a1a2e] rounded mb-4 w-full" />
                        <div className="h-4 bg-[#e5e7eb] dark:bg-[#1a1a2e] rounded w-2/3" />
                      </div>
                    </Card>
                  ))}
                </div>
              ) : filteredPosts.length === 0 ? (
                <div className="text-center py-12 sm:py-16">
                  <p className="text-lg text-[var(--text-secondary)] mb-4">No articles found</p>
                  <p className="text-[var(--text-secondary)] mb-8">Try adjusting your search or filter criteria</p>
                  <Button onClick={() => {
                    setSearchQuery('');
                    setSelectedCategory('All');
                  }} variant="outline" className="rounded-full">
                    Clear Filters
                  </Button>
                </div>
              ) : viewMode === 'grid' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5 sm:gap-4">
                  {visiblePosts.map((post, index) => (
                    <React.Fragment key={post.slug}>
                      <Link href={`/blog/${post.slug}`} aria-label={post.title} className="block h-full">
                      <Card className="reveal-card card-premium overflow-hidden h-full hover:shadow-2xl transition-all duration-300 hover:scale-[1.02] group">
                      <div className="w-full">
                        <ResponsiveImage
                          src={post.image || post.coverImage || post.featuredImage || '/images/prompts/cinematic-sunset-beach-portrait.webp'}
                          alt={post.featuredImageAltText || post.title}
                          className="w-full"
                          loading="lazy"
                          sizes="(max-width: 640px) 100vw, (max-width: 768px) 50vw, (max-width: 1200px) 33vw, 25vw"
                          preserveAspect
                          responsiveCloudinary
                          disableHoverZoom
                        />
                        </div>
                        <div className="px-3 py-2.5">
                          <CardTitle className="text-sm sm:text-[15px] leading-snug line-clamp-2 group-hover:text-primary transition-colors">
                            {post.title}
                          </CardTitle>
                        </div>
                      </Card>
                      </Link>
                    </React.Fragment>
                  ))}
                </div>
              ) : loading ? (
                <div className="max-w-4xl mx-auto space-y-6">
                  {Array.from({ length: 6 }).map((_, index) => (
                    <Card key={`skeleton-list-${index}`} className="overflow-hidden">
                      <div className="md:flex">
                        <div className="md:w-1/3">
                          <div className="h-48 bg-[#f9fafb] dark:bg-[#111118] animate-pulse" />
                        </div>
                        <div className="md:w-2/3 p-6">
                          <div className="flex items-center gap-2 mb-3">
                            <div className="h-4 bg-[#e5e7eb] dark:bg-[#1a1a2e] rounded w-20" />
                            <div className="h-4 bg-[#e5e7eb] dark:bg-[#1a1a2e] rounded w-24" />
                          </div>
                          <div className="h-4 bg-[#e5e7eb] dark:bg-[#1a1a2e] rounded mb-3 w-full" />
                          <div className="h-4 bg-[#e5e7eb] dark:bg-[#1a1a2e] rounded mb-4 w-2/3" />
                          <div className="h-4 bg-[#e5e7eb] dark:bg-[#1a1a2e] rounded w-full" />
                        </div>
                      </div>
                    </Card>
                  ))}
                </div>
              ) : (
                <div className="max-w-4xl mx-auto space-y-6">
                  {visiblePosts.map((post, index) => (
                    <React.Fragment key={post.slug}>
                    <Link href={`/blog/${post.slug}`} aria-label={post.title} className="block">
                    <Card className="reveal-card card-premium overflow-hidden hover:shadow-lg transition-all duration-300 hover:border-primary/50 group">
                      <div className="flex">
                        <div className="w-1/3 shrink-0">
                          <ResponsiveImage
                            src={post.image || post.coverImage || post.featuredImage || '/images/prompts/cinematic-sunset-beach-portrait.webp'}
                            alt={post.featuredImageAltText || post.title}
                            className="w-full"
                            loading="lazy"
                            sizes="(max-width: 768px) 33vw, 25vw"
                            preserveAspect
                            responsiveCloudinary
                            disableHoverZoom
                          />
                        </div>
                        <div className="w-2/3 p-3 flex items-center">
                          <CardTitle className="text-[15px] leading-snug line-clamp-2 group-hover:text-primary transition-colors">
                            {post.title}
                          </CardTitle>
                        </div>
                      </div>
                    </Card>
                    </Link>
                    </React.Fragment>
                  ))}
                </div>
              )}

              {/* Load more: the full list is 34 articles, so only the first
                  page renders up front and the rest loads on demand. */}
              {!loading && gridPosts.length > 0 && (
                <div className="mt-10 text-center">
                  <p className="mb-4 text-sm text-[var(--text-secondary)]">
                    Showing {displayedPostsCount} of {filteredPosts.length} articles
                  </p>
                  {hasMorePosts && (
                    <Button
                      onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}
                      variant="outline"
                      size="lg"
                      className="rounded-full"
                    >
                      Load More Articles
                    </Button>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* Newsletter: full-width section below the whole list, so it no
              longer breaks the article grid after the 6th card. Placement
              only — the NewsletterSignup component itself is untouched. */}
          <NewsletterSignup variant="inline" />
        </main>

        <BackToTopButton />
        <Footer />
      </div>
    </>
  );
};

export default BlogPage;
