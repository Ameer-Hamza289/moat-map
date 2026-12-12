'use client';
// Animated sections below the hero. Each plays once when scrolled into view;
// with reduced motion every one jumps straight to its final state.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useInView, useReducedMotion } from 'motion/react';
import { ArrowRightIcon, CheckIcon, FileTextIcon, RadarIcon, SearchIcon, TargetIcon, XIcon } from 'lucide-react';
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

/* ───────────── Before / after ───────────── */

// Chips are centred on these points (percent of the canvas), so lines in a 0–100 viewBox meet them exactly.
const MESS = [
  { t: 'G2 reviews', tag: 'copied by hand', x: 20, y: 16 },
  { t: 'Reddit threads', tag: 'no link kept', x: 70, y: 12 },
  { t: 'Rival pricing pages', tag: 'out of date', x: 44, y: 46 },
  { t: 'Spreadsheet', tag: null, x: 16, y: 74 },
  { t: 'Notes doc', tag: 'which source?', x: 76, y: 68 },
  { t: 'Launch news', tag: null, x: 46, y: 90 },
];
const LINKS: [number, number][] = [[0, 1], [0, 2], [1, 2], [2, 3], [2, 4], [4, 5], [3, 5]];

const BRIEF = 'Rival B’s customers say support replies take “a few days” and several are switching to tools with live chat.';
const BRIEF_ITEMS = ['Gap: no same-day support in the segment', 'Idea: same-day support on the team plan', 'First week: shared inbox, 4-hour reply target'];

export function BeforeAfter() {
  // 1–6 chips, 7 packet crosses, 8 brief streams, 9–11 checklist, 12 sources
  const { ref, step } = useSequence(12, 260, 150);
  const words = BRIEF.split(' ');
  return (
    <div ref={ref} className="mt-12 grid items-stretch gap-4 lg:grid-cols-[1fr_56px_1fr]">
      {/* Today */}
      <div className={`${card} relative overflow-hidden bg-[#FBFDFF] p-6`}>
        <p className={`${mono} flex items-center gap-2 text-xs text-[#B4431F]`}><span className="size-1.5 rounded-full bg-[#E5603A]" />Today · six tabs, no trail</p>
        <div className="relative mt-4 h-[300px]">
          <svg aria-hidden className="absolute inset-0 size-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none">
            {LINKS.map(([a, b], i) => (
              <motion.line
                key={i}
                x1={MESS[a].x} y1={MESS[a].y} x2={MESS[b].x} y2={MESS[b].y}
                stroke="#E5603A" strokeOpacity={0.4} strokeWidth={1} strokeDasharray="4 4" vectorEffect="non-scaling-stroke"
                initial={{ opacity: 0 }} animate={{ opacity: step > Math.max(a, b) ? 1 : 0 }} transition={{ duration: 0.4 }}
              />
            ))}
          </svg>
          {MESS.map((m, i) => (
            <div key={m.t} className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${m.x}%`, top: `${m.y}%` }}>
              <AnimatePresence>
                {step > i && (
                  <motion.div {...pop} className="relative">
                    {/* a little restless: these tabs never sit still */}
                    <span className="ba-jitter inline-flex rounded-lg border border-[#0B3A5E]/12 bg-white px-2.5 py-1.5 text-[13px] whitespace-nowrap shadow-sm" style={{ animationDelay: `${-i * 0.7}s` }}>{m.t}</span>
                    {m.tag && (
                      <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.25 }} className={`${mono} absolute top-full left-1/2 mt-1 flex -translate-x-1/2 items-center gap-1 text-[10px] whitespace-nowrap text-[#B4431F]`}>
                        <XIcon className="size-3" />{m.tag}
                      </motion.span>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ))}
        </div>
      </div>

      {/* The run in between */}
      <div aria-hidden className="relative hidden items-center justify-center lg:flex">
        <span className="absolute inset-x-0 top-1/2 h-px bg-[#C9E6F8]" />
        <motion.span className="absolute top-1/2 left-0 h-px origin-left bg-[#1D9BF0]" style={{ width: '100%' }} initial={{ scaleX: 0 }} animate={{ scaleX: step >= 7 ? 1 : 0 }} transition={{ duration: 0.5, ease: EASE }} />
        <motion.span
          className="absolute top-1/2 -mt-1 size-2 rounded-full bg-[#1D9BF0] shadow-[0_0_0_3px_rgba(29,155,240,.22),0_0_12px_2px_rgba(29,155,240,.6)]"
          initial={{ left: '0%', opacity: 0 }} animate={step >= 7 ? { left: ['0%', '100%'], opacity: [1, 1, 0] } : {}} transition={{ duration: 0.5, ease: 'linear' }}
        />
        <span className="relative grid size-9 place-items-center rounded-full bg-white text-[#1D9BF0] ring-1 ring-[#1D9BF0]/30"><ArrowRightIcon className="size-4" /></span>
      </div>

      {/* With one run */}
      <div className={`${card} flex flex-col p-6 shadow-[0_24px_50px_-28px_rgba(11,58,94,0.35)]`}>
        <p className={`${mono} flex items-center gap-2 text-xs text-[#0B6DB7]`}><span className="size-1.5 rounded-full bg-[#1D9BF0]" />With one run</p>
        <div className="mt-4 flex flex-1 flex-col rounded-xl border border-[#0B3A5E]/10 bg-[#F8FCFF] p-5">
          <div className="flex items-center justify-between">
            <span className={`${mono} text-[11px] tracking-wider text-[#0A1F33]/50 uppercase`}>Cited brief · cal.com</span>
            <span className={`${mono} text-[11px] text-[#0A1F33]/40`}>3 rivals · 14 sources</span>
          </div>
          <p className="mt-4 min-h-[52px] text-[15px] leading-relaxed">
            {words.map((w, i) => (
              <motion.span key={i} initial={{ opacity: 0 }} animate={{ opacity: step >= 8 ? 1 : 0 }} transition={{ delay: step >= 8 ? i * 0.03 : 0, duration: 0.2 }}>
                {i === words.length - 1 ? <>{w.replace(/\.$/, '')}<Chip n={6} />.</> : w}{i === 9 && <Chip n={5} />}{' '}
              </motion.span>
            ))}
          </p>
          <ul className="mt-4 space-y-2 text-sm">
            {BRIEF_ITEMS.map((t, i) => (
              <motion.li key={t} className="flex gap-2" initial={{ opacity: 0, x: -6 }} animate={step >= 9 + i ? { opacity: 1, x: 0 } : {}} transition={{ duration: 0.35, ease: EASE }}>
                <CheckIcon className="mt-0.5 size-4 shrink-0 text-[#1D9BF0]" />{t}
              </motion.li>
            ))}
          </ul>
          <motion.ol className={`${mono} mt-auto space-y-1 border-t border-[#0B3A5E]/10 pt-3 text-[11px] text-[#0A1F33]/55`} initial={{ opacity: 0 }} animate={{ opacity: step >= 12 ? 1 : 0 }} transition={{ duration: 0.4 }} style={{ marginTop: 'auto' }}>
            <li className="pt-4"><span className="text-[#0B6DB7]">[5]</span> forum thread · rival-b support complaints</li>
            <li><span className="text-[#0B6DB7]">[6]</span> review page · live chat alternatives</li>
          </motion.ol>
        </div>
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
