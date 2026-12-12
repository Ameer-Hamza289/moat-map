'use client';
// Landing hero. Opening sequence is pure CSS so the headline paints before any script runs.
// Interactive parts: the typed URL personalises the workflow, Analyze plays one fast pass and
// hands over to /analyze, hovering a step explains it, and the cloud layers drift on scroll.
import { useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { motion, useReducedMotion, useScroll, useTransform } from 'motion/react';
import { ArrowRightIcon, Loader2Icon } from 'lucide-react';
import WorkflowHero from './WorkflowHero';
import CrawlField from './CrawlField';

const display = 'font-[family-name:var(--font-display)] tracking-tight';
const mono = 'font-[family-name:var(--font-mono)]';
const EASE_OUT = 'cubic-bezier(.22,1,.36,1)';

// Opening sequence (ms): eyebrow 100 · words from 200, 40 apart · underline 550 · body + form 650 · stage 900.
const HERO_CSS = `
@keyframes hero-rise{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
@keyframes hero-draw{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}
@keyframes hero-drift{from{transform:translate3d(0,0,0) scale(1)}to{transform:translate3d(-36px,18px,0) scale(1.04)}}
.hero-rise{animation:hero-rise .6s ${EASE_OUT} both}
.hero-word{display:inline-block;animation:hero-rise .55s ${EASE_OUT} both}
.hero-underline{stroke-dasharray:1;stroke-dashoffset:1;animation:hero-draw .6s cubic-bezier(.65,0,.35,1) .55s forwards}
.hero-drift{animation:hero-drift 18s ease-in-out infinite alternate}
@keyframes hero-ticker{to{transform:translateX(-50%)}}
.hero-ticker{animation:hero-ticker 28s linear infinite}
@media (prefers-reduced-motion: reduce){
  .hero-rise,.hero-word,.hero-drift,.hero-ticker{animation:none}
  .hero-underline{animation:none;stroke-dashoffset:0}
}`;

const MODES = [
  { id: 'strategy', label: 'My startup', placeholder: 'yourstartup.com', button: 'Analyze my startup' },
  { id: 'one', label: 'One competitor', placeholder: 'competitor.com', button: 'Research this rival' },
] as const;
type ModeId = (typeof MODES)[number]['id'];

const TICKER = ['reddit.com/r/SaaS', 'g2.com/reviews', 'rival-b.com/pricing', 'news.ycombinator.com', 'trustpilot.com', 'rival-a.com/changelog'];

const BEFORE = ['Find', 'where', 'your', 'rivals’', 'customers', 'are'];
const AFTER = ['Build', 'that.'];
const wordDelay = (i: number) => ({ animationDelay: `${200 + i * 40}ms` });

/** "https://www.Acme.com/pricing?x" → "acme.com" */
function toDomain(s: string) {
  return s.trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '').split(/[/?#\s]/)[0].toLowerCase();
}

export default function Hero() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState('');
  const [starting, setStarting] = useState(false);
  const [mode, setMode] = useState<ModeId>('strategy');
  const m = MODES.find((x) => x.id === mode)!;
  const domain = toDomain(url);
  const short = domain.length > 22 ? `${domain.slice(0, 21)}…` : domain;

  // Scroll depth: the cloud layers move slower than the page. Nothing else in the hero reacts to scroll.
  const reduce = useReducedMotion();
  const { scrollY } = useScroll();
  const farY = useTransform(scrollY, [0, 700], [0, reduce ? 0 : 140]);
  const nearY = useTransform(scrollY, [0, 700], [0, reduce ? 0 : 60]);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!domain) { input.current?.focus(); return; }
    if (!starting) setStarting(true); // WorkflowHero plays the fast pass, then calls go()
  }
  const go = () => router.push(`/analyze?startup=${encodeURIComponent(domain)}${mode === 'one' ? '&mode=one' : ''}`);

  return (
    <section className="relative overflow-hidden">
      <style>{HERO_CSS}</style>

      {/* Sky and clouds */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[900px] bg-gradient-to-b from-[#BFE3FA] via-[#DDF0FC] to-[#F3F9FE]" />
      <motion.div aria-hidden style={{ y: farY }} className="pointer-events-none absolute -top-24 right-[-10%]">
        <div className="hero-drift size-[520px] rounded-full bg-[#7CC8F5]/40 blur-3xl" />
      </motion.div>
      <motion.div aria-hidden style={{ y: nearY }} className="pointer-events-none absolute top-40 left-[-12%]">
        <div className="hero-drift size-[380px] rounded-full bg-white/60 blur-3xl" style={{ animationDelay: '-9s' }} />
      </motion.div>

      <CrawlField />

      <div className="relative mx-auto max-w-6xl px-5 pt-28 pb-16 lg:pt-36">
        <div className="mx-auto flex max-w-3xl flex-col items-center text-center">
          <p className={`hero-rise ${mono} mb-5 inline-flex items-center gap-2 rounded-full bg-white/70 px-3 py-1 text-xs text-[#0B3A5E] ring-1 ring-[#0B3A5E]/10`} style={{ animationDelay: '100ms' }}>
            <span className="relative flex size-1.5"><span className="absolute inset-0 animate-ping rounded-full bg-[#1D9BF0] opacity-60 motion-reduce:hidden" /><span className="size-1.5 rounded-full bg-[#1D9BF0]" /></span>
            Live web research · powered by Olostep
          </p>

          <h1 className={`${display} text-5xl leading-[1.04] font-semibold sm:text-6xl lg:text-[4.25rem]`}>
            {BEFORE.map((w, i) => <span key={w}><span className="hero-word" style={wordDelay(i)}>{w}</span>{' '}</span>)}
            <span className="hero-word relative text-[#1D9BF0]" style={wordDelay(BEFORE.length)}>
              unhappy
              <svg aria-hidden viewBox="0 0 200 12" preserveAspectRatio="none" className="absolute -bottom-1.5 left-0 h-3 w-full overflow-visible">
                <path d="M3 8 C 50 2, 140 2, 197 6" pathLength={1} fill="none" stroke="#7CC8F5" strokeWidth={5} strokeLinecap="round" className="hero-underline" />
              </svg>
            </span>
            <span className="hero-word" style={wordDelay(BEFORE.length)}>.</span>{' '}
            {AFTER.map((w, i) => <span key={w}><span className="hero-word text-[#0A1F33]/35" style={wordDelay(BEFORE.length + 1 + i)}>{w}</span>{' '}</span>)}
          </h1>

          {/* One card: what to analyze, then the URL */}
          <form onSubmit={submit} className="hero-rise mt-10 w-full max-w-xl rounded-2xl bg-white/80 p-2 text-left shadow-[0_24px_50px_-24px_rgba(11,58,94,0.45)] ring-1 ring-[#0B3A5E]/10 backdrop-blur" style={{ animationDelay: '650ms' }}>
            <div role="radiogroup" aria-label="What to analyze" className="flex gap-1 px-1 pb-2">
              {MODES.map((x) => (
                <button
                  key={x.id}
                  type="button"
                  role="radio"
                  aria-checked={mode === x.id}
                  disabled={starting}
                  onClick={() => setMode(x.id)}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${mode === x.id ? 'bg-[#EAF6FE] text-[#0B6DB7]' : 'text-[#0A1F33]/55 hover:text-[#0A1F33]'}`}
                >
                  {x.label}
                </button>
              ))}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <label htmlFor="hero-url" className="sr-only">{mode === 'one' ? 'Competitor’s website' : 'Your startup’s website'}</label>
              <input
                ref={input}
                id="hero-url"
                name="startup"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                disabled={starting}
                placeholder={m.placeholder}
                autoComplete="url"
                className="h-12 w-full rounded-xl border border-[#0B3A5E]/12 bg-white px-4 text-base outline-none transition focus:border-[#1D9BF0] focus:ring-4 focus:ring-[#1D9BF0]/20 disabled:opacity-70 sm:flex-1"
              />
              <button
                type="submit"
                disabled={starting}
                className="group inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[#0B3A5E] px-5 font-medium text-white transition hover:bg-[#0A2F4D] focus-visible:ring-4 focus-visible:ring-[#1D9BF0]/40 focus-visible:outline-none disabled:cursor-wait"
              >
                {starting ? <>Starting<Loader2Icon className="size-4 animate-spin" /></> : <>{m.button}<ArrowRightIcon className="size-4 transition-transform group-hover:translate-x-0.5" /></>}
              </button>
            </div>
          </form>

          {/* Below xl the floating pages are hidden: a ticker of what gets crawled instead */}
          <div aria-hidden className="hero-rise mt-6 w-full max-w-xl overflow-hidden [mask-image:linear-gradient(90deg,transparent,#000_15%,#000_85%,transparent)] xl:hidden" style={{ animationDelay: '800ms' }}>
            <div className="hero-ticker flex w-max gap-2">
              {[...TICKER, ...TICKER].map((t, i) => (
                <span key={i} className={`${mono} rounded-md bg-white/70 px-2 py-1 text-[11px] text-[#0A1F33]/55 ring-1 ring-[#0B3A5E]/8`}>{t}</span>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-20 sm:mt-24">
          <WorkflowHero domain={short || undefined} fast={starting} onFastDone={go} />
        </div>
      </div>
    </section>
  );
}
