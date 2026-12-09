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

function CartIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="9" cy="20" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="17" cy="20" r="1.6" fill="currentColor" stroke="none" />
      <path d="M3 3h2l2.4 12.2a1.8 1.8 0 0 0 1.8 1.4h7.9a1.8 1.8 0 0 0 1.8-1.4L20.5 7H6" />
    </svg>
  );
}

function GiftIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="8" width="18" height="4" rx="1" />
      <path d="M5 12v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8M12 8v13" />
      <path d="M12 8c-2.2 0-4-1.1-4-2.7C8 3.9 9.1 3 10.3 3c1.5 0 1.7 2.4 1.7 5Zm0 0c2.2 0 4-1.1 4-2.7C16 3.9 14.9 3 13.7 3 12.2 3 12 5.4 12 8Z" />
    </svg>
  );
}

export default function PromptAveroPromo() {
  return (
    <aside
      data-prompt-avero-promo="1"
      aria-labelledby="prompt-avero-promo-title"
      className="relative mt-2 overflow-hidden rounded-2xl border border-[#ff7a1a]/70 bg-[#11141b] px-3.5 py-3 text-[#F9FAFB] sm:px-4 sm:py-3.5"
    >
      <Script src="https://gumroad.com/js/gumroad.js" strategy="lazyOnload" />

      <p className="inline-flex rounded-full bg-gradient-to-r from-[#ff8a00] to-[#ff6a00] px-2.5 py-1 text-[9px] font-extrabold uppercase leading-none tracking-[0.08em] text-[#161006]">
        Prompt pack by Prompt Avero
      </p>

      <h2
        id="prompt-avero-promo-title"
        className="mt-2 text-[19px] font-extrabold leading-tight tracking-[-0.02em] text-white sm:text-[21px]"
      >
        111 Curated AI Image Prompt Pack
      </h2>

      <p className="mt-1 max-w-[58ch] text-[12px] leading-5 text-[#aeb6c4]">
        Unlock 111 curated prompts to create stunning AI portraits, artistic
        visuals and professional images.
      </p>

      <p className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <span className="text-[13px] font-semibold text-[#8b93a3]">
          <s>$14.00</s>
          <span className="sr-only">Original price $14.00</span>
        </span>
        <span className="text-[23px] font-black leading-none tracking-[-0.02em] text-white">
          $7.70
        </span>
        <span className="rounded-full border border-[#ff8a00]/70 bg-[#2a1705] px-2 py-1 text-[10px] font-extrabold uppercase leading-none tracking-[0.04em] text-[#ff9a1f]">
          45% off
        </span>
      </p>

      <div className="mt-3 flex gap-2">
        <a
          href={PROMPT_AVERO_PURCHASE_URL}
          target="_blank"
          rel="sponsored noopener noreferrer"
          aria-label="Buy the 111 Curated AI Image Prompt Pack for $7.70 on Gumroad (opens the Gumroad checkout popup on this page)"
          className="flex min-h-[40px] min-w-0 flex-[1.25] items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#ff8a00] to-[#ff5f00] px-2 py-2 text-center text-[13px] font-extrabold text-[#171006] transition duration-150 hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ffb25e] focus-visible:ring-offset-2 focus-visible:ring-offset-[#11141b] active:brightness-95 sm:text-sm"
        >
          <CartIcon />
          <span>I Want This</span>
        </a>

        <a
          href={PROMPT_AVERO_SAMPLE_PDF_PATH}
          download="prompt-avero-5-free-sample-prompts.pdf"
          aria-label="Download 5 free sample prompts as a PDF"
          className="flex min-h-[40px] min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full border border-[#697386] bg-transparent px-2 py-2 text-center text-[12px] font-bold text-white transition duration-150 hover:border-[#9aa5b8] hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ffb25e] focus-visible:ring-offset-2 focus-visible:ring-offset-[#11141b] sm:text-[13px]"
        >
          <GiftIcon />
          <span>Try 5 Prompts (FREE)</span>
        </a>
      </div>

      <p className="mt-2.5 flex flex-wrap items-center justify-center gap-x-1.5 text-center text-[11px] leading-4 text-[#aeb6c4]">
        <span aria-hidden="true" className="text-[#ff9a1f]">⚡</span>
        <span>Instant Download</span>
        <span aria-hidden="true">·</span>
        <span aria-hidden="true">▭</span>
        <span>One-time Payment</span>
      </p>

      <p className="mt-1 text-center text-[11px] leading-4 text-[#aeb6c4]">
        This product is on{' '}
        <a
          href={PROMPT_AVERO_PURCHASE_URL}
          target="_blank"
          rel="sponsored noopener noreferrer"
          className="font-bold text-[#ff9a1f] underline underline-offset-2"
        >
          Gumroad
        </a>
      </p>
    </aside>
  );
}
