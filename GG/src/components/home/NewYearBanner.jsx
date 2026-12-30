'use client';

import { useLayoutEffect, useState } from 'react';
import Link from 'next/link';

// Premium New Year 2027 announcement banner (homepage only, above navigation).
// Campaign ends after 3 January 2027. Remove this component and its import in
// HomeLanding.jsx after the campaign; nothing else depends on it.
const CAMPAIGN_END = new Date('2027-01-04T00:00:00');
const STORAGE_KEY = 'aqprompts-new-year-2027-banner-dismissed';

const PARTICLES = [
  { left: '4%', top: '68%', size: 3, delay: '0s', duration: '5.2s' },
  { left: '11%', top: '24%', size: 2, delay: '1.1s', duration: '6s' },
  { left: '19%', top: '78%', size: 2, delay: '2s', duration: '5.6s' },
  { left: '31%', top: '18%', size: 3, delay: '.6s', duration: '6.4s' },
  { left: '46%', top: '82%', size: 2, delay: '1.7s', duration: '5.4s' },
  { left: '58%', top: '16%', size: 2, delay: '.3s', duration: '6.1s' },
  { left: '69%', top: '76%', size: 3, delay: '2.4s', duration: '5.8s' },
  { left: '79%', top: '22%', size: 2, delay: '1.4s', duration: '6.3s' },
  { left: '88%', top: '70%', size: 2, delay: '.9s', duration: '5.5s' },
  { left: '95%', top: '28%', size: 3, delay: '2.1s', duration: '6s' },
];

function Firework({ side, delay }) {
  return (
    <span aria-hidden="true" className={`ny-firework ny-firework-${side}`} style={{ animationDelay: delay }}>
      {Array.from({ length: 8 }).map((_, index) => (
        <span key={index} style={{ transform: `rotate(${index * 45}deg) translateY(-11px)` }} />
      ))}
    </span>
  );
}

export default function NewYearBanner() {
  const [visible, setVisible] = useState(true);

  // Runs before paint after hydration, so a dismissed/expired banner does
  // not flash or shift the page.
  useLayoutEffect(() => {
    if (Date.now() >= CAMPAIGN_END.getTime()) {
      setVisible(false);
      return;
    }
    try {
      if (window.localStorage.getItem(STORAGE_KEY) === '1') setVisible(false);
    } catch {
      // Storage can be unavailable (private mode); banner simply shows.
    }
  }, []);

  if (!visible) return null;

  const dismiss = () => {
    try {
      window.localStorage.setItem(STORAGE_KEY, '1');
    } catch {
      // Ignore storage errors; dismissal still applies for this page view.
    }
    setVisible(false);
  };

  return (
    <section aria-label="Happy New Year 2027 announcement" className="ny-banner">
      <style>{`
        .ny-banner{position:relative;overflow:hidden;color:#fff;background:radial-gradient(ellipse 55% 160% at 50% 50%,rgba(255,170,40,.16),transparent 62%),linear-gradient(90deg,#070708 0%,#17130d 28%,#241a0c 50%,#17130d 72%,#070708 100%);border-bottom:1px solid rgba(245,197,66,.45);animation:ny-enter .55s ease-out both}
        .ny-banner-inner{position:relative;z-index:2;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;column-gap:18px;row-gap:4px;max-width:80rem;min-height:64px;margin:0 auto;padding:8px 48px;text-align:center}
        .ny-title{margin:0;font-size:15px;font-weight:900;letter-spacing:.14em;line-height:1;white-space:nowrap}
        .ny-year{display:inline-block;margin-left:8px;font-size:34px;font-weight:900;letter-spacing:.02em;line-height:.95;vertical-align:-5px;background:linear-gradient(100deg,#b97a12 0%,#f5c542 28%,#fff3c4 50%,#f5c542 72%,#ff6b35 100%);background-size:220% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 0 10px rgba(245,197,66,.45));animation:ny-sweep 2.6s ease-in-out infinite}
        .ny-divider{width:1px;height:30px;background:linear-gradient(transparent,rgba(245,197,66,.75),transparent)}
        .ny-tagline{margin:0;font-size:13.5px;font-weight:600;letter-spacing:.04em;color:#f3e5c3;white-space:nowrap}
        .ny-cta{display:inline-flex;align-items:center;gap:6px;padding:8px 16px;border-radius:9999px;background:linear-gradient(90deg,#ff6b35,#f5c542);color:#1a1206;font-size:13px;font-weight:900;white-space:nowrap;text-decoration:none;box-shadow:0 0 0 rgba(245,197,66,0);animation:ny-glow 2s ease-in-out infinite;transition:transform .18s ease}
        .ny-cta:hover{transform:translateY(-1px)}
        .ny-cta:focus-visible,.ny-close:focus-visible{outline:2px solid #fff;outline-offset:2px}
        .ny-close{position:absolute;z-index:3;top:50%;right:10px;display:flex;width:32px;height:32px;transform:translateY(-50%);align-items:center;justify-content:center;border:0;border-radius:9999px;background:transparent;color:rgba(255,255,255,.72);font-size:20px;line-height:1;cursor:pointer}
        .ny-close:hover{background:rgba(255,255,255,.1);color:#fff}
        .ny-particle{position:absolute;z-index:1;border-radius:9999px;background:#ffd968;opacity:.55;box-shadow:0 0 8px 2px rgba(245,197,66,.75);pointer-events:none;animation:ny-float ease-in-out infinite}
        .ny-firework{position:absolute;z-index:1;top:50%;width:4px;height:4px;pointer-events:none;animation:ny-burst 3.2s ease-out infinite}
        .ny-firework-left{left:3.5%}
        .ny-firework-right{right:3.5%}
        .ny-firework>span{position:absolute;left:1px;top:1px;width:2.5px;height:10px;box-shadow:0 0 6px rgba(255,170,40,.9);border-radius:2px;background:linear-gradient(#ffe9a8,#ff8a2a);transform-origin:center}
        @keyframes ny-enter{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:none}}
        @keyframes ny-sweep{0%,100%{background-position:110% 0}50%{background-position:-10% 0}}
        @keyframes ny-glow{0%,100%{box-shadow:0 0 10px rgba(245,197,66,.45)}50%{box-shadow:0 0 26px rgba(255,150,40,.9)}}
        @keyframes ny-float{0%,100%{transform:translateY(4px) scale(.8);opacity:.35}50%{transform:translateY(-6px) scale(1.25);opacity:1}}
        @keyframes ny-burst{0%,55%{opacity:0;transform:scale(.4)}68%{opacity:1}100%{opacity:0;transform:scale(1.5)}}
        @media (max-width:900px){.ny-divider{display:none}.ny-tagline{order:3;flex-basis:100%}}
        @media (max-width:560px){.ny-banner-inner{flex-direction:column;flex-wrap:nowrap;justify-content:center;min-height:56px;max-height:56px;padding:4px 34px;column-gap:0;row-gap:3px}.ny-title{flex:none;font-size:11px;letter-spacing:.1em;line-height:1;text-align:center}.ny-year{font-size:20px;margin-left:5px;vertical-align:-3px}.ny-tagline{display:none}.ny-cta{padding:3px 12px;font-size:10.5px;gap:4px;line-height:1.25}.ny-close{top:6px;right:5px;width:26px;height:26px;transform:none;font-size:17px;background:rgba(255,255,255,.08)}.ny-firework-left{left:14px}.ny-firework-right{right:40px}}
        @media (prefers-reduced-motion:reduce){.ny-banner,.ny-year,.ny-cta,.ny-particle,.ny-firework{animation:none}.ny-cta{transition:none}}
      `}</style>

      {PARTICLES.map((particle, index) => (
        <span
          key={index}
          aria-hidden="true"
          className="ny-particle"
          style={{
            left: particle.left,
            top: particle.top,
            width: particle.size + 2,
            height: particle.size + 2,
            animationDelay: particle.delay,
            animationDuration: particle.duration,
          }}
        />
      ))}
      <Firework side="left" delay="0s" />
      <Firework side="right" delay="2.4s" />

      <div className="ny-banner-inner">
        <p className="ny-title">
          HAPPY NEW YEAR<span className="ny-year">2027!</span>
        </p>
        <span aria-hidden="true" className="ny-divider" />
        <p className="ny-tagline">A New Year. A New Vision. Endless Creativity.</p>
        <Link href="/blog/new-year-ai-photo-prompts" className="ny-cta">
          Explore New Year Prompts <span aria-hidden="true">→</span>
        </Link>
      </div>

      <button type="button" aria-label="Close New Year banner" onClick={dismiss} className="ny-close">
        ×
      </button>
    </section>
  );
}
