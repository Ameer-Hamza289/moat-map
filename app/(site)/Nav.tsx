'use client';
// Floating pill nav: clear over the hero, frosted once you scroll, current section highlighted.
import { useEffect, useState } from 'react';

const LINKS = [['how', 'How it works'], ['output', 'What you get'], ['sources', 'Sources'], ['faq', 'FAQ']] as const;

export default function Nav({ name }: { name: string }) {
  const [scrolled, setScrolled] = useState(false);
  const [active, setActive] = useState('');

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    const io = new IntersectionObserver(
      (es) => es.forEach((e) => setActive((a) => (e.isIntersecting ? e.target.id : a === e.target.id ? '' : a))),
      { rootMargin: '-45% 0px -50% 0px' },
    );
    LINKS.forEach(([id]) => { const el = document.getElementById(id); if (el) io.observe(el); });
    return () => { window.removeEventListener('scroll', onScroll); io.disconnect(); };
  }, []);

  return (
    <header className="fixed inset-x-0 top-3 z-50 px-3">
      <div
        className={`mx-auto flex max-w-6xl items-center justify-between rounded-2xl px-4 py-2.5 transition-[background-color,box-shadow,backdrop-filter] duration-300 ${
          scrolled ? 'bg-white/75 shadow-[0_8px_30px_-12px_rgba(11,58,94,0.25)] ring-1 ring-[#0B3A5E]/10 backdrop-blur-md' : ''
        }`}
      >
        <a href="/" aria-label={name} className="flex items-center gap-2 font-[family-name:var(--font-display)] text-lg font-semibold tracking-tight">
          <img src="/logo-mark.png" alt="" className="size-8 sm:hidden" />
          <img src="/logo.png" alt="" className="hidden h-8 w-auto sm:block" />
        </a>
        <nav className="hidden items-center gap-1 text-sm md:flex">
          {LINKS.map(([id, label]) => (
            <a
              key={id}
              href={`#${id}`}
              aria-current={active === id ? 'true' : undefined}
              className={`rounded-lg px-3 py-1.5 transition-colors ${active === id ? 'bg-[#1D9BF0]/10 text-[#0B6DB7]' : 'text-[#0A1F33]/65 hover:text-[#0A1F33]'}`}
            >
              {label}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-1">
        <a href="/login" className="rounded-lg px-3 py-1.5 text-sm text-[#0A1F33]/65 transition-colors hover:text-[#0A1F33]">Sign in</a>
        <a href="/analyze" className="rounded-xl bg-[#0B3A5E] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#0A2F4D]">Get started</a>
        </div>
      </div>
    </header>
  );
}
