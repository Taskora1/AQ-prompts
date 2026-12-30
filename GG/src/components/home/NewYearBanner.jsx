'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

// Seasonal homepage banner. Remove this component and its import in
// HomeLanding.jsx after New Year; nothing else depends on it.
const TARGET = new Date('2027-01-01T00:00:00');

function remaining() {
  const diff = Math.max(0, TARGET.getTime() - Date.now());
  return {
    days: Math.floor(diff / 86400000),
    hours: Math.floor(diff / 3600000) % 24,
    minutes: Math.floor(diff / 60000) % 60,
    seconds: Math.floor(diff / 1000) % 60,
  };
}

export default function NewYearBanner() {
  const [time, setTime] = useState(null);

  useEffect(() => {
    setTime(remaining());
    const id = setInterval(() => setTime(remaining()), 1000);
    return () => clearInterval(id);
  }, []);

  const units = time
    ? [
        [time.days, 'Days'],
        [time.hours, 'Hours'],
        [time.minutes, 'Minutes'],
        [time.seconds, 'Seconds'],
      ]
    : [];

  return (
    <section aria-label="Happy New Year 2027" className="bg-gradient-to-r from-[#111118] via-[#3b0764] to-[#7c2d12] text-white">
      <div className="mx-auto flex max-w-7xl flex-col items-center gap-4 px-4 py-6 text-center sm:px-6 lg:flex-row lg:justify-between lg:text-left">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.2em] text-amber-300">Countdown to 2027</p>
          <h2 className="mt-1 text-2xl font-black sm:text-3xl">Happy New Year 2027</h2>
          <p className="mt-1 text-sm text-white/80">Celebrate with fresh AI photo prompts for the new year.</p>
        </div>
        <div className="flex items-center gap-2" role="timer" aria-label="Time remaining until New Year 2027">
          {units.map(([value, label]) => (
            <div key={label} className="min-w-[62px] rounded-xl bg-white/10 px-2 py-2">
              <div className="text-xl font-black tabular-nums">{String(value).padStart(2, '0')}</div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-white/70">{label}</div>
            </div>
          ))}
        </div>
        <Link
          href="/blog/new-year-ai-photo-prompts"
          className="inline-flex shrink-0 items-center justify-center rounded-xl bg-amber-400 px-5 py-3 text-sm font-black text-[#111118] transition hover:bg-amber-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          New Year Photo Prompts
        </Link>
      </div>
    </section>
  );
}
