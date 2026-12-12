'use client';
// Animated sections below the hero. Each plays once when scrolled into view;
// with reduced motion every one jumps straight to its final state.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useInView, useMotionValue, useReducedMotion, useScroll, useTransform, type MotionValue } from 'motion/react';
import { CheckIcon, FileTextIcon, RadarIcon, SearchIcon, TargetIcon, XIcon } from 'lucide-react';
import { EASE } from './motion';

const mono = 'font-[family-name:var(--font-mono)]';
const display = 'font-[family-name:var(--font-display)] tracking-tight';
const card = 'rounded-2xl border border-[#0B3A5E]/10 bg-white';

/** Steps 0..n, one every `ms`, starting when `ref` scrolls into view. */
function useSequence(n: number, ms: number, startDelay = 0) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.35 });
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

const BRIEF = 'Rival B’s customers say support replies take “a few days” and several are switching to tools with live chat.';

/* ───────────── Before / after: the mess becomes the brief, as you scroll ───────────── */

// Loose scraps of manual research, typed straight on the canvas (y in %; x in % from the left, or from the right when negative).
const SCRAPS = [
  { t: '“support takes days”', note: 'copied from G2, link lost', x: 4, y: 6, r: -3, size: 'text-lg', font: 'display' },
  { t: '$12/seat?? or $15', note: 'out of date', x: -4, y: 14, r: 2, size: 'text-base', font: 'mono' },
  { t: 'reddit.com/r/SaaS/comments/8f…', note: null, x: 10, y: 34, r: -1, size: 'text-sm', font: 'mono' },
  { t: 'rival B launched something?', note: 'which source?', x: -6, y: 46, r: 3, size: 'text-base', font: 'body' },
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
  const start = 0.12 + i * 0.05, end = start + 0.38;
  const x = useTransform(p, [start, end], [0, 60]);
  const opacity = useTransform(p, [start, end], [1, 0.12]);
  const blur = useTransform(p, [start, end], ['blur(0px)', 'blur(3px)']);
  const font = s.font === 'display' ? display : s.font === 'mono' ? mono : '';
  return (
    <motion.div className="absolute" style={{ ...(s.x < 0 ? { right: `${-s.x}%` } : { left: `${s.x}%` }), top: `${s.y}%`, x, opacity, filter: blur }}>
      <span className="ba-jitter" style={{ animationDelay: `${-i * 0.6}s`, rotate: `${s.r}deg` }}>
        <span className={`${font} ${s.size} whitespace-nowrap text-[#0A1F33]/75`}>{s.t}</span>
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
        <p className={`${mono} flex items-center gap-2 text-xs text-[#0B6DB7]`}><span className="size-1.5 rounded-full bg-[#1D9BF0]" />With one run · cited brief for cal.com</p>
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
          <p><span className="text-[#0B6DB7]">[5]</span> forum thread · rival-b support complaints</p>
          <p><span className="text-[#0B6DB7]">[6]</span> review page · live chat alternatives</p>
          <p className="pt-1 text-[#0A1F33]/40">3 rivals · 14 sources · 118 credits · 2m 41s</p>
        </Appear>
      </div>
    </div>
  );
}

/* ───────────── How it works ───────────── */

const STEPS = [
  { icon: FileTextIcon, title: 'Read your site', text: 'Profiles what you sell, who it is for and what it costs.', api: 'olostep · maps + scrapes' },
  { icon: RadarIcon, title: 'Find rivals', text: 'Picks your closest competitors and reads their pricing and launches.', api: 'olostep · answers' },
  { icon: SearchIcon, title: 'Mine complaints', text: 'Finds what their customers, and yours, dislike, in forums and reviews.', api: 'olostep · searches' },
  { icon: TargetIcon, title: 'Rank and plan', text: 'Scores ideas by impact, confidence and effort, then plans the top three.', api: 'your LLM · from cited data' },
];

export function HowSteps() {
  // A run passes through the four steps: each lights up, then is checked off.
  const { ref, step } = useSequence(STEPS.length + 1, 650, 200);
  return (
    <div ref={ref} className="relative mt-12">
      {/* track behind the icons (desktop) */}
      <div aria-hidden className="absolute top-[38px] right-[12.5%] left-[12.5%] hidden h-0.5 rounded-full bg-[#DDEFFB] md:block">
        <motion.span className="block h-full origin-left rounded-full bg-[#1D9BF0]" initial={{ scaleX: 0 }} animate={{ scaleX: Math.min(Math.max(step - 1, 0), 3) / 3 }} transition={{ duration: 0.6, ease: EASE }} />
      </div>
      <ol className="relative grid gap-4 md:grid-cols-4">
        {STEPS.map((s, i) => {
          const active = step === i + 1, done = step > i + 1;
          return (
            <motion.li
              key={s.title}
              initial={{ opacity: 0, y: 16 }}
              animate={step >= 1 ? { opacity: 1, y: 0 } : {}}
              transition={{ duration: 0.5, ease: EASE, delay: i * 0.08 }}
              className={`${card} relative p-5 transition-[border-color,box-shadow] duration-300 ${active ? 'border-[#1D9BF0] shadow-[0_0_0_4px_rgba(29,155,240,.14)]' : done ? 'border-[#1D9BF0]/40' : ''}`}
            >
              <div className="flex items-center justify-between">
                <span className={`relative grid size-9 place-items-center rounded-[10px] transition-colors duration-300 ${active || done ? 'bg-[#1D9BF0] text-white' : 'bg-[#EAF6FE] text-[#0B6DB7]'}`}>
                  <s.icon className="size-[18px]" />
                  {active && <span className="absolute inset-0 animate-ping rounded-[10px] bg-[#1D9BF0]/40 motion-reduce:hidden" />}
                </span>
                <span className="flex items-center gap-1.5">
                  <span className={`${mono} text-xs text-[#0A1F33]/35`}>0{i + 1}</span>
                  <AnimatePresence>{done && <motion.span {...pop}><CheckIcon className="size-4 text-[#1D9BF0]" strokeWidth={2.5} /></motion.span>}</AnimatePresence>
                </span>
              </div>
              <h3 className={`${display} mt-4 text-lg font-semibold`}>{s.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-[#0A1F33]/65">{s.text}</p>
              <p className={`${mono} mt-4 inline-block rounded-md bg-[#F3F9FE] px-2 py-0.5 text-[11px] text-[#0B6DB7] ring-1 ring-[#1D9BF0]/15`}>{s.api}</p>
            </motion.li>
          );
        })}
      </ol>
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
  { n: 5, text: 'forum thread · rival-b support complaints' },
  { n: 6, text: 'review page · live chat alternatives' },
];

export function SourcesDemo() {
  // 1 cited sentence, 2 uncited claim appears, 3 check step strikes it, 4 source list
  const { ref, step } = useSequence(4, 700, 100);
  const [hover, setHover] = useState<number | null>(null);
  const chip = (n: number) => (
    <span onMouseEnter={() => setHover(n)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(n)} onBlur={() => setHover(null)} tabIndex={0} className="cursor-default rounded outline-none focus-visible:ring-2 focus-visible:ring-[#1D9BF0]">
      <Chip n={n} active={hover === n} />
    </span>
  );
  return (
    <div ref={ref} className={`${card} mt-12 max-w-2xl p-6 shadow-sm`}>
      <motion.p className="leading-relaxed" initial={{ opacity: 0 }} animate={{ opacity: step >= 1 ? 1 : 0 }} transition={{ duration: 0.4 }}>
        Customers of Rival B say replies take “a few days”{chip(5)} and several are switching to tools with live chat{chip(6)}.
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
          <li key={s.n} className={`-mx-2 rounded px-2 py-0.5 transition-colors ${hover === s.n ? 'bg-[#1D9BF0]/10 text-[#0A1F33]' : ''}`}>
            <span className="text-[#0B6DB7]">[{s.n}]</span> {s.text}
          </li>
        ))}
      </motion.ol>
      <p className={`${mono} mt-3 text-[10px] text-[#0A1F33]/40`}>Hover a number to see its source.</p>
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
