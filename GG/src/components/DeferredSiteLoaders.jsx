'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';

const WebpushrLoader = dynamic(() => import('@/components/WebpushrLoader'), {
  ssr: false,
  loading: () => null,
});
const LazyAnalytics = dynamic(() => import('@/components/LazyAnalytics'), {
  ssr: false,
  loading: () => null,
});
const CookieConsentManager = dynamic(
  () => import('@/components/CookieConsentManager'),
  { ssr: false, loading: () => null },
);
const FloatingWhatsAppChannel = dynamic(
  () => import('@/components/FloatingWhatsAppChannel'),
  { ssr: false, loading: () => null },
);

// Third-party and non-critical UI loads lazily, off the critical path:
// - Cookie consent (and through it GA + Clarity, which already wait for
//   consent and then idle) mounts after first paint, on idle or first
//   engagement, whichever comes first, with a 3s cap so the banner and
//   stored-consent application are never delayed long.
// - WhatsApp floating button mounts with the same lazy group.
// - Webpushr keeps its engagement-or-30s rule so its opt-in prompt does
//   not pop up before the visitor has engaged.
export default function DeferredSiteLoaders({
  enableVercelAnalytics = false,
  gaId = '',
  clarityId = '',
}) {
  const [consentGroup, setConsentGroup] = useState(false);
  const [webpushrGroup, setWebpushrGroup] = useState(false);

  useEffect(() => {
    let done = false;
    const enable = () => {
      if (done) return;
      done = true;
      window.removeEventListener('scroll', enable, { passive: true });
      window.removeEventListener('pointerdown', enable);
      window.removeEventListener('keydown', enable);
      if ('requestIdleCallback' in window) {
        window.requestIdleCallback(() => setConsentGroup(true), { timeout: 2000 });
      } else {
        setConsentGroup(true);
      }
    };
    window.addEventListener('scroll', enable, { passive: true });
    window.addEventListener('pointerdown', enable);
    window.addEventListener('keydown', enable);
    const timeout = window.setTimeout(enable, 3000);
    return () => {
      done = true;
      window.removeEventListener('scroll', enable, { passive: true });
      window.removeEventListener('pointerdown', enable);
      window.removeEventListener('keydown', enable);
      window.clearTimeout(timeout);
    };
  }, []);

  useEffect(() => {
    let done = false;
    const enable = () => {
      if (done) return;
      done = true;
      window.removeEventListener('scroll', onEngage, { passive: true });
      window.removeEventListener('pointerdown', onEngage);
      window.clearTimeout(timeout);
      if ('requestIdleCallback' in window) {
        window.requestIdleCallback(() => setWebpushrGroup(true), { timeout: 5000 });
      } else {
        setWebpushrGroup(true);
      }
    };
    const onEngage = () => enable();
    window.addEventListener('scroll', onEngage, { passive: true });
    window.addEventListener('pointerdown', onEngage);
    const timeout = window.setTimeout(enable, 30000);
    return () => {
      done = true;
      window.removeEventListener('scroll', onEngage, { passive: true });
      window.removeEventListener('pointerdown', onEngage);
      window.clearTimeout(timeout);
    };
  }, []);

  return (
    <>
      {consentGroup ? (
        <>
          <CookieConsentManager gaId={gaId} clarityId={clarityId} />
          <FloatingWhatsAppChannel />
        </>
      ) : null}
      {webpushrGroup ? (
        <>
          <WebpushrLoader />
          {enableVercelAnalytics ? <LazyAnalytics /> : null}
        </>
      ) : null}
    </>
  );
}
