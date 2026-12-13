'use client';
// Animated sections below the hero. Each plays once when scrolled into view;
// with reduced motion every one jumps straight to its final state.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useInView, useMotionValue, useReducedMotion, useScroll, useTransform, type MotionValue } from 'motion/react';
import { CheckIcon, XIcon } from 'lucide-react';
import { EASE } from './motion';

const mono = 'font-[family-name:var(--font-mono)]';
const display = 'font-[family-name:var(--font-display)] tracking-tight';
const card = 'rounded-2xl border border-[#0B3A5E]/10 bg-white';

/** Steps 0..n, one every `ms`, starting when `ref` scrolls into view. */
function useSequence(n: number, ms: number, startDelay = 0, amount = 0.35) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount });
  const reduce = useReducedMotion();
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!inView) return;
    if (reduce) { setStep(n); return; }
    const ts = Array.from({ length: n }, (_, i) => setTimeout(() => setStep(i + 1), startDelay + i * ms));
    return () => ts.forEach(clearTimeout);
  }, [inView, reduce, n, ms, startDelay]);
  return { ref, step };
}

export function Chip({ n, active = false }: { n: number; active?: boolean }) {
  return (
    <sup className={`${mono} top-0 mx-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded px-1 text-[10px] font-medium ring-1 transition-colors ${active ? 'bg-[#1D9BF0] text-white ring-[#1D9BF0]' : 'bg-[#1D9BF0]/12 text-[#0B6DB7] ring-[#1D9BF0]/30'}`}>
      {n}
    </sup>
  );
}

const pop = { initial: { opacity: 0, y: 6, scale: 0.96 }, animate: { opacity: 1, y: 0, scale: 1 }, transition: { duration: 0.35, ease: EASE } };

const BRIEF = 'Competitor B’s customers say support replies take “a few days” and several are switching to tools with live chat.';

/* ───────────── Before / after: the mess becomes the brief, as you scroll ───────────── */

// Loose scraps of manual research, typed straight on the canvas (y in %; x in % from the left, or from the right when negative).
const SCRAPS = [
  { t: '“support takes days”', note: 'copied from G2, link lost', x: 4, y: 6, r: -3, size: 'text-lg', font: 'display' },
  { t: '$12/seat?? or $15', note: 'out of date', x: -4, y: 14, r: 2, size: 'text-base', font: 'mono' },
  { t: 'reddit.com/r/SaaS/comments/8f…', note: null, x: 10, y: 34, r: -1, size: 'text-sm', font: 'mono' },
  { t: 'competitor B launched something?', note: 'which source?', x: -6, y: 46, r: 3, size: 'text-base', font: 'body' },
  { t: 'TODO: check their pricing again', note: null, x: 2, y: 62, r: -2, size: 'text-sm', font: 'mono' },
  { t: 'spreadsheet_v3_final.xlsx', note: null, x: -2, y: 74, r: 1, size: 'text-sm', font: 'mono' },
  { t: 'people want live chat (?)', note: 'no source', x: 12, y: 88, r: -2, size: 'text-base', font: 'body' },
] as const;

const ROWS = [
  ['Gap', 'No same-day support anywhere in the segment', 5],
  ['Idea', 'Same-day support on the team plan', 6],
  ['First week', 'Shared inbox, 4-hour reply target', null],
] as const;

function Scrap({ s, i, p }: { s: (typeof SCRAPS)[number]; i: number; p: MotionValue<number> }) {
  const start = 0.45 + i * 0.04, end = start + 0.3;
  const x = useTransform(p, [start, end], [0, 18]);
  const opacity = useTransform(p, [start, end], [1, 0.6]);
  const font = s.font === 'display' ? display : s.font === 'mono' ? mono : '';
  return (
    <motion.div className="absolute" style={{ ...(s.x < 0 ? { right: `${-s.x}%` } : { left: `${s.x}%` }), top: `${s.y}%`, x, opacity }}>
      <span className="ba-jitter" style={{ animationDelay: `${-i * 0.6}s`, rotate: `${s.r}deg` }}>
        <span className={`${font} ${s.size} whitespace-nowrap text-[#0A1F33]/80`}>{s.t}</span>
      </span>
      {s.note && (
        <span className={`${mono} mt-0.5 flex items-center gap-1 text-[10px] whitespace-nowrap text-[#B4431F]`}><XIcon className="size-3" />{s.note}</span>
      )}
    </motion.div>
  );
}

function Appear({ p, at, children, className }: { p: MotionValue<number>; at: number; children: ReactNode; className?: string }) {
  const opacity = useTransform(p, [at, at + 0.14], [0, 1]);
  const y = useTransform(p, [at, at + 0.14], [14, 0]);
  return <motion.div className={className} style={{ opacity, y }}>{children}</motion.div>;
}

export function BeforeAfter() {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 80%', 'end 45%'] });
  const still = useMotionValue(1);
  const p = reduce ? still : scrollYProgress;
  const briefRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress: briefProgress } = useScroll({ target: briefRef, offset: ['start 80%', 'end 55%'] });
  const q = reduce ? still : briefProgress;
  const dotY = useTransform(p, [0.05, 0.85], ['0%', '100%']);
  const lit = useTransform(p, [0.05, 0.85], [0, 1]);
  const words = BRIEF.split(' ');

  return (
    <div ref={ref} className="relative mt-14 grid overflow-x-clip gap-10 lg:grid-cols-[1fr_1px_1fr] lg:gap-14">
      {/* Today: scraps on the canvas */}
      <div>
        <p className={`${mono} flex items-center gap-2 text-xs text-[#B4431F]`}><span className="size-1.5 rounded-full bg-[#E5603A]" />Today · six tabs, no trail</p>
        <div className="relative mt-6 h-[340px]">
          {SCRAPS.map((s, i) => <Scrap key={s.t} s={s} i={i} p={p} />)}
        </div>
      </div>

      {/* The run: a line the dot travels down as you scroll */}
      <div aria-hidden className="relative hidden lg:block">
        <span className="absolute inset-0 bg-gradient-to-b from-transparent via-[#BFE3FA] to-transparent" />
        <motion.span className="absolute inset-x-0 top-0 origin-top bg-[#1D9BF0]" style={{ height: '100%', scaleY: lit }} />
        <motion.span className="absolute left-1/2 -ml-[5px] size-2.5 rounded-full bg-[#1D9BF0] shadow-[0_0_0_4px_rgba(29,155,240,.18),0_0_16px_3px_rgba(29,155,240,.55)]" style={{ top: dotY }} />
      </div>

      {/* With one run: the brief, set as type */}
      <div ref={briefRef}>
        <p className={`${mono} flex items-center gap-2 text-xs text-[#0B6DB7]`}><span className="size-1.5 rounded-full bg-[#1D9BF0]" />With MoatMap · growth brief for cal.com</p>
        <Appear p={q} at={0} className="mt-6">
          <p className={`${display} text-2xl leading-snug font-semibold sm:text-[1.7rem]`}>
            {words.map((w, i) => (
              <span key={i}>{i === words.length - 1 ? <>{w.replace(/\.$/, '')}<Chip n={6} />.</> : w}{i === 9 && <Chip n={5} />}{' '}</span>
            ))}
          </p>
        </Appear>
        <dl className="mt-8 border-t border-[#0B3A5E]/10">
          {ROWS.map(([k, v, n], i) => (
            <Appear key={k} p={q} at={0.2 + i * 0.12} className="grid grid-cols-[96px_1fr] gap-4 border-b border-[#0B3A5E]/10 py-3 text-[15px]">
              <dt className={`${mono} pt-0.5 text-xs text-[#0A1F33]/45`}>{k}</dt>
              <dd>{v}{n && <Chip n={n} />}</dd>
            </Appear>
          ))}
        </dl>
        <Appear p={q} at={0.65} className={`${mono} mt-4 space-y-1 text-[11px] text-[#0A1F33]/50`}>
          <p><span className="text-[#0B6DB7]">[5]</span> forum thread · competitor-b support complaints</p>
          <p><span className="text-[#0B6DB7]">[6]</span> review page · live chat alternatives</p>
          <p className="pt-1 text-[#0A1F33]/40">3 competitors · 14 sources · 118 credits · 2m 41s</p>
        </Appear>
      </div>
    </div>
  );
}

/* ───────────── How it works: the web calls of one run, streamed ───────────── */

// [endpoint, target, result, seconds]; the last line is the finished brief.
const LOG = [
  ['Map site', 'cal.com', '12 pages', '0.8s'],
  ['Read pages', 'cal.com/pricing', 'pricing read', '1.1s'],
  ['Ask', '“closest competitors to cal.com”', '3 competitors', '4.2s'],
  ['Read pages', 'competitor-b.com/pricing', '$15/seat', '1.3s'],
  ['Search the web', 'competitor-b support slow · reddit', '9 threads', '2.0s'],
  ['Search the web', 'competitor-b reviews · g2', '14 reviews', '1.8s'],
  ['Read pages', 'news.ycombinator.com/item?id=…', 'launch found', '0.9s'],
] as const;

export function RunLog() {
  // each line: appears pending (step = 2i+1), then resolves (step = 2i+2).
  // Starts as soon as the log peeks into view and runs fast (~1.6 s), so it keeps up with scrolling.
  const { ref, step } = useSequence(LOG.length * 2 + 1, 110, 0, 0.05);
  const done = step > LOG.length * 2;
  return (
    <div ref={ref} className={`${mono} mt-12 text-[13px]`}>
      <p className="flex items-center gap-3 border-b border-[#0B3A5E]/10 pb-3 text-xs text-[#0A1F33]/45">
        <span className={`size-1.5 rounded-full ${done ? 'bg-[#2FA36B]' : 'animate-pulse bg-[#1D9BF0]'}`} />
        run · cal.com · {done ? 'finished' : 'running'}
      </p>
      <ol>
        {LOG.map(([api, target, result, t], i) => {
          const shown = step >= 2 * i + 1, ok = step >= 2 * i + 2;
          return (
            <motion.li
              key={i}
              className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-0.5 border-b border-dashed border-[#0B3A5E]/10 py-2.5 sm:grid-cols-[150px_1fr_120px_48px]"
              initial={{ opacity: 0, x: -8 }} animate={shown ? { opacity: 1, x: 0 } : {}} transition={{ duration: 0.3, ease: EASE }}
            >
              <span className="text-[#0B6DB7]">{api}</span>
              <span className="col-span-2 truncate text-[#0A1F33]/70 sm:order-none sm:col-span-1 max-sm:order-last">{target}</span>
              <span className={`transition-colors ${ok ? 'text-[#0A1F33]' : 'text-[#0A1F33]/35'}`}>{ok ? `✓ ${result}` : 'working…'}</span>
              <span className="hidden text-right text-[#0A1F33]/40 sm:block">{ok ? t : ''}</span>
            </motion.li>
          );
        })}
      </ol>
      <motion.p
        className="mt-4 flex flex-wrap items-baseline gap-x-6 gap-y-1"
        initial={{ opacity: 0, y: 6 }} animate={done ? { opacity: 1, y: 0 } : {}} transition={{ duration: 0.4, ease: EASE }}
      >
        <span className="font-semibold text-[#0A1F33]">✓ cited brief ready</span>
        <span className="text-[#0A1F33]/50">3 ideas · 14 sources · 118 credits · 2m 41s</span>
        <span className="text-[#0A1F33]/40">ranked from the cited data only</span>
      </motion.p>
    </div>
  );
}

/* ───────────── What you get: ranked ideas sort themselves ───────────── */

const IDEAS = [
  { t: 'Calendar sync', score: 0.51, n: 8 },
  { t: 'Flat team pricing', score: 0.92, n: 3 },
  { t: 'Same-day support', score: 0.74, n: 5 },
];

export function RankedIdeas() {
  // 1 bars fill (unsorted), 2 the list sorts by score
  const { ref, step } = useSequence(2, 1100, 100);
  const list = step >= 2 ? [...IDEAS].sort((a, b) => b.score - a.score) : IDEAS;
  return (
    <div ref={ref}>
      <ul className="mt-6 space-y-4">
        {list.map((x, i) => (
          <motion.li key={x.t} layout transition={{ layout: { duration: 0.6, ease: EASE } }}>
            <div className="flex items-baseline justify-between text-sm">
              <span><span className={`${mono} mr-2 text-white/40`}>{step >= 2 ? i + 1 : '–'}</span>{x.t}<Chip n={x.n} /></span>
              <span className={`${mono} text-xs text-[#7CC8F5]`}>{x.score.toFixed(2)}</span>
            </div>
            <span className="mt-1.5 block h-1.5 rounded-full bg-white/10">
              <motion.span className="block h-full origin-left rounded-full bg-[#7CC8F5]" initial={{ scaleX: 0 }} animate={{ scaleX: step >= 1 ? x.score : 0 }} transition={{ duration: 0.8, ease: EASE }} />
            </span>
          </motion.li>
        ))}
      </ul>
      <p className={`${mono} mt-5 text-[11px] text-white/45`}>score = impact × confidence ÷ effort</p>
    </div>
  );
}

/** Rows that slide in one after another once in view. */
export function Stagger({ children, className, gap = 0.08 }: { children: ReactNode[]; className?: string; gap?: number }) {
  const ref = useRef<HTMLUListElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.4 });
  return (
    <ul ref={ref} className={className}>
      {children.map((c, i) => (
        <motion.li key={i} initial={{ opacity: 0, y: 8 }} animate={inView ? { opacity: 1, y: 0 } : {}} transition={{ duration: 0.4, ease: EASE, delay: 0.15 + i * gap }}>
          {c}
        </motion.li>
      ))}
    </ul>
  );
}

/* ───────────── Sources: the check step drops an uncited claim ───────────── */

const SOURCES = [
  { n: 5, text: 'forum thread · competitor-b support complaints', url: 'reddit.com/r/SaaS/comments/…/competitor_b_support', who: 'u/ops_lead · 41 points',
    before: 'Opened a ticket with Competitor B on Monday. Replies take ', quote: '“a few days”', after: ', every single time. Thinking of leaving.' },
  { n: 6, text: 'review page · live chat alternatives', url: 'g2.com/products/competitor-b/reviews', who: 'Verified user · 2 of 5 stars',
    before: 'Good product, slow support. ', quote: 'We switched to a tool with live chat', after: ' last month and get answers in minutes.' },
] as const;

/** The page a citation points to, with the cited words highlighted. */
function SourcePage({ s }: { s: (typeof SOURCES)[number] }) {
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.35, ease: EASE }} className="absolute inset-0 flex flex-col bg-[#F8FCFF]">
      <div className={`${mono} flex items-center gap-2 border-b border-[#0B3A5E]/10 px-4 py-2.5 text-[11px] text-[#0A1F33]/50`}>
        <span className="flex gap-1">{[0, 1, 2].map((i) => <span key={i} className="size-2 rounded-full bg-[#0B3A5E]/12" />)}</span>
        <span className="truncate">{s.url}</span>
        <span className="ml-auto shrink-0 rounded bg-[#1D9BF0]/12 px-1.5 text-[#0B6DB7]">[{s.n}]</span>
      </div>
      <div className="flex-1 p-5">
        <p className={`${mono} text-[11px] text-[#0A1F33]/45`}>{s.who}</p>
        <p className="mt-2 leading-relaxed text-[#0A1F33]/80">
          {s.before}
          <motion.mark
            className="rounded-sm bg-no-repeat px-0.5 text-[#0A1F33]"
            style={{ backgroundImage: 'linear-gradient(rgba(29,155,240,.22),rgba(29,155,240,.22))', backgroundColor: 'transparent' }}
            initial={{ backgroundSize: '0% 100%' }} animate={{ backgroundSize: '100% 100%' }} transition={{ duration: 0.6, ease: EASE, delay: 0.25 }}
          >
            {s.quote}
          </motion.mark>
          {s.after}
        </p>
        <div className="mt-5 space-y-2" aria-hidden>
          {[0.92, 0.78, 0.6].map((w, i) => <span key={i} className="block h-2 rounded-full bg-[#0B3A5E]/6" style={{ width: `${w * 100}%` }} />)}
        </div>
      </div>
      <p className={`${mono} border-t border-[#0B3A5E]/10 px-4 py-2.5 text-[10px] text-[#0A1F33]/45`}>Read in full by the agent · quoted, not paraphrased</p>
    </motion.div>
  );
}

export function SourcesDemo() {
  // 1 cited sentence, 2 uncited claim appears, 3 check step strikes it, 4 source list and the first source page
  const { ref, step } = useSequence(4, 700, 100);
  const [hover, setHover] = useState<number | null>(null);
  const shown = SOURCES.find((s) => s.n === (hover ?? (step >= 4 ? 5 : null)));
  const point = (n: number) => ({ onMouseEnter: () => setHover(n), onMouseLeave: () => setHover(null), onFocus: () => setHover(n), onBlur: () => setHover(null), tabIndex: 0 });
  const chip = (n: number) => (
    <span {...point(n)} className="cursor-default rounded outline-none focus-visible:ring-2 focus-visible:ring-[#1D9BF0]">
      <Chip n={n} active={shown?.n === n} />
    </span>
  );
  return (
    <div ref={ref} className="mt-12 grid gap-4 md:grid-cols-2">
      <div className={`${card} p-6 shadow-sm`}>
        <p className={`${mono} mb-4 text-[11px] uppercase tracking-wider text-[#0A1F33]/45`}>The brief</p>
        <motion.p className="leading-relaxed" initial={{ opacity: 0 }} animate={{ opacity: step >= 1 ? 1 : 0 }} transition={{ duration: 0.4 }}>
          Customers of Competitor B say replies take “a few days”{chip(5)} and several are switching to tools with live chat{chip(6)}.
        </motion.p>
        <motion.div className="relative mt-2 inline-flex items-center gap-2" initial={{ opacity: 0 }} animate={{ opacity: step >= 2 ? 1 : 0 }} transition={{ duration: 0.4 }}>
          <span className={`relative leading-relaxed transition-colors duration-500 ${step >= 3 ? 'text-[#0A1F33]/35' : ''}`}>
            Most users want a mobile app.
            <motion.span aria-hidden className="absolute top-1/2 left-0 h-[1.5px] w-full origin-left bg-[#E5603A]/70" initial={{ scaleX: 0 }} animate={{ scaleX: step >= 3 ? 1 : 0 }} transition={{ duration: 0.45, ease: EASE }} />
          </span>
          <AnimatePresence>
            {step >= 3 && <motion.span {...pop} className={`${mono} rounded bg-[#FDECEC] px-1.5 py-0.5 text-[10px] text-[#9B2C2C]`}>dropped · no source</motion.span>}
          </AnimatePresence>
        </motion.div>
        <motion.ol className={`${mono} mt-5 space-y-1 border-t border-[#0B3A5E]/10 pt-4 text-xs text-[#0A1F33]/60`} initial={{ opacity: 0 }} animate={{ opacity: step >= 4 ? 1 : 0 }} transition={{ duration: 0.4 }}>
          {SOURCES.map((s) => (
            <li key={s.n} {...point(s.n)} className={`-mx-2 cursor-default rounded px-2 py-0.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[#1D9BF0] ${shown?.n === s.n ? 'bg-[#1D9BF0]/10 text-[#0A1F33]' : ''}`}>
              <span className="text-[#0B6DB7]">[{s.n}]</span> {s.text}
            </li>
          ))}
        </motion.ol>
        <p className={`${mono} mt-3 text-[10px] text-[#0A1F33]/40`}>Hover or focus a number to open its source.</p>
      </div>

      {/* The source itself: the cited words, highlighted on the page they came from */}
      <div aria-live="polite" className={`${card} relative min-h-[300px] overflow-hidden bg-[#F8FCFF]`}>
        {!shown && <p className={`${mono} absolute inset-0 grid place-items-center text-xs text-[#0A1F33]/35`}>waiting for the check step…</p>}
        <AnimatePresence>{shown && <SourcePage key={shown.n} s={shown} />}</AnimatePresence>
      </div>
    </div>
  );
}

/* ───────────── Final call to action: a packet runs into the form ───────────── */

export function CtaGlow({ children }: { children: ReactNode }) {
  const { ref, step } = useSequence(2, 900, 200);
  return (
    <div ref={ref} className="relative">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 -bottom-8 h-px bg-white/15">
        <motion.span
          className="absolute -top-1 size-2 rounded-full bg-white shadow-[0_0_0_3px_rgba(255,255,255,.25),0_0_14px_3px_rgba(124,200,245,.9)]"
          initial={{ left: '0%', opacity: 0 }} animate={step >= 1 ? { left: ['0%', '50%'], opacity: [0, 1, 1] } : {}} transition={{ duration: 0.9, ease: 'easeInOut' }}
        />
      </div>
      <div className={`rounded-2xl transition-shadow duration-700 ${step >= 2 ? 'shadow-[0_0_0_6px_rgba(124,200,245,.25),0_0_40px_6px_rgba(124,200,245,.35)]' : ''}`}>{children}</div>
    </div>
  );
}
