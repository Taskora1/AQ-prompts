'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

// Seasonal slim announcement bar. Remove this component and its import in
// HomeLanding.jsx after New Year; nothing else depends on it.
const TARGET = new Date('2027-01-01T00:00:00');
const pad = (n) => String(n).padStart(2, '0');

function remaining() {
  const diff = Math.max(0, TARGET.getTime() - Date.now());
  return [
    Math.floor(diff / 86400000),
    Math.floor(diff / 3600000) % 24,
    Math.floor(diff / 60000) % 60,
    Math.floor(diff / 1000) % 60,
  ].map(pad).join(':');
}

export default function NewYearBanner() {
  const [time, setTime] = useState('--:--:--:--');
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    if (sessionStorage.getItem('ny-banner-closed')) { setClosed(true); return; }
    setTime(remaining());
    const id = setInterval(() => setTime(remaining()), 1000);
    return () => clearInterval(id);
  }, []);

  if (closed) return null;

  return (
    <section aria-label="Happy New Year 2027" className="relative overflow-hidden bg-gradient-to-r from-[#050914] via-[#101a3a] to-[#050914] text-white">
      <style>{`
        @keyframes ny-twinkle { 0%,100%{opacity:.15;transform:scale(.7)} 50%{opacity:.9;transform:scale(1.25)} }
        .ny-sparkle{position:absolute;width:4px;height:4px;border-radius:9999px;background:#fbbf24;animation:ny-twinkle 2.6s ease-in-out infinite;pointer-events:none}
        @media (prefers-reduced-motion: reduce){.ny-sparkle{animation:none}}
      `}</style>
      <span className="ny-sparkle" style={{ left: '6%', top: '30%' }} />
      <span className="ny-sparkle" style={{ left: '22%', top: '65%', animationDelay: '.7s' }} />
      <span className="ny-sparkle" style={{ right: '18%', top: '25%', animationDelay: '1.2s' }} />
      <span className="ny-sparkle" style={{ right: '5%', top: '60%', animationDelay: '1.8s' }} />
      <div className="mx-auto flex min-h-[52px] max-w-7xl flex-wrap items-center justify-center gap-x-3 gap-y-1 px-10 py-2 text-center sm:flex-nowrap sm:px-12">
        <p className="whitespace-nowrap text-[13px] font-extrabold tracking-wide sm:text-sm">
          <span className="text-amber-300">✦</span> Happy New Year 2027
        </p>
        <span role="timer" aria-label="Countdown to New Year 2027, days hours minutes seconds"
          className="whitespace-nowrap rounded-md bg-white/10 px-2 py-0.5 font-mono text-[13px] font-bold tabular-nums text-amber-200 sm:text-sm">
          {time}
        </span>
        <Link href="/blog/new-year-ai-photo-prompts"
          className="whitespace-nowrap rounded-full bg-amber-400 px-3 py-1 text-xs font-extrabold text-[#111118] transition hover:bg-amber-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white">
          New Year Prompts →
        </Link>
      </div>
      <button type="button" aria-label="Close banner"
        onClick={() => { sessionStorage.setItem('ny-banner-closed', '1'); setClosed(true); }}
        className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-white/70 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white">
        ×
      </button>
    </section>
  );
}
