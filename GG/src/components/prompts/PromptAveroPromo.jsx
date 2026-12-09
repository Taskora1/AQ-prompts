import Script from 'next/script';

// Prompt Avero product promotion for prompt detail pages.
// Rendered inside the black image container, directly below the example
// image caption, as part of the React tree so it also appears on SPA
// navigation (list -> detail), not only on direct page loads.
//
// Purchase destination: the owner's Gumroad referral link.
// gumroad.js opens Gumroad's checkout overlay on this page, only when the
// CTA is clicked (never on page load). target="_blank" stays as a fallback
// if the script fails to load. The free sample PDF is served from
// /public/downloads/.

export const PROMPT_AVERO_PURCHASE_URL =
  'https://gumroad.com/a/820840803/tvrwnn';

export const PROMPT_AVERO_SAMPLE_PDF_PATH =
  '/downloads/prompt-avero-5-free-sample-prompts.pdf';

export default function PromptAveroPromo() {
  return (
    <aside
      data-prompt-avero-promo="1"
      aria-labelledby="prompt-avero-promo-title"
      className="mt-1 rounded-b-2xl border-t border-white/[0.08] bg-[#111118] px-4 pb-4 pt-4 text-[#F9FAFB] sm:px-5"
    >
      <Script src="https://gumroad.com/js/gumroad.js" strategy="lazyOnload" />

      <p className="text-[10px] font-bold uppercase leading-4 tracking-[0.18em] text-[#FED7AA]">
        Prompt pack by Prompt Avero
      </p>

      <h2
        id="prompt-avero-promo-title"
        className="mt-1.5 max-w-[34ch] text-[17px] font-bold leading-6 text-white sm:text-lg"
      >
        111 Curated AI Image Prompt Pack
      </h2>

      <p className="mt-1.5 max-w-[52ch] text-[13px] leading-5 text-[#d4dae3]">
        Unlock 111 curated prompts to create stunning AI portraits, artistic
        visuals and professional images.
      </p>

      <p className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="text-sm font-semibold text-[#9ca3af]">
          <s>$14.00</s>
          <span className="sr-only">Original price $14.00</span>
        </span>
        <span className="text-[22px] font-black leading-7 text-white">
          $6.44
        </span>
        <span className="rounded-full border border-[#FED7AA]/40 bg-[#FED7AA]/10 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#FED7AA]">
          54% off
        </span>
      </p>

      <div className="mt-3 flex gap-2.5">
        <a
          href={PROMPT_AVERO_PURCHASE_URL}
          target="_blank"
          rel="sponsored noopener noreferrer"
          aria-label="Buy the 111 Curated AI Image Prompt Pack for $6.44 on Gumroad (opens the Gumroad checkout popup on this page)"
          className="flex min-h-11 min-w-0 flex-1 items-center justify-center rounded-xl bg-[#FF6B35] px-3 py-2.5 text-center text-[15px] font-bold text-[#111118] transition-colors duration-150 hover:bg-[#ff7d4d] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FED7AA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#111118] active:bg-[#e85d28]"
        >
          I Want This
        </a>

        <a
          href={PROMPT_AVERO_SAMPLE_PDF_PATH}
          download="prompt-avero-5-free-sample-prompts.pdf"
          aria-label="Download 5 free sample prompts as a PDF"
          className="flex min-h-11 min-w-0 flex-1 items-center justify-center rounded-xl border border-[#FED7AA]/40 bg-transparent px-3 py-2.5 text-center text-[13px] font-semibold text-[#FED7AA] transition-colors duration-150 hover:border-[#FED7AA] hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FED7AA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#111118]"
        >
          Try 5 Prompts (FREE)
        </a>
      </div>

      <p className="mt-2 text-center text-[11px] leading-4 text-[#9ca3af]">
        Instant Download · One-time Payment
      </p>

      <p className="mt-1.5 text-center text-[11px] leading-4 text-[#9ca3af]">
        This product is on{' '}
        <a
          href={PROMPT_AVERO_PURCHASE_URL}
          target="_blank"
          rel="sponsored noopener noreferrer"
          className="font-semibold text-[#FED7AA] underline underline-offset-2"
        >
          Gumroad
        </a>
      </p>
    </aside>
  );
}
