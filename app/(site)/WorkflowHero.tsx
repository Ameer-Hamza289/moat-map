'use client';
// Scripted loop of the real pipeline: read site → find rivals (fan-out) → mine complaints → rank & plan → cited brief.
// One shared 12 s CSS timeline keeps every element in sync. No animation library, no card: it sits on the hero.
//
// Pixel rules:
// - Desktop stage is 1100 px wide so it renders at exactly 1:1 inside the 1112 px hero column (no fractional scaling).
// - Every box sits on integer coordinates; connection rows are on even y values so 2 px lines stay crisp.
// - Below 860 px the stage switches to a vertical 320 px layout instead of shrinking the horizontal one.
import { useEffect, useRef, useState } from 'react';
import { CheckIcon, FileTextIcon, RadarIcon, SearchIcon, TargetIcon, type LucideIcon } from 'lucide-react';

const L = 12; // loop length, seconds
const HOLD = 11.3; // everything stays "done" until here
const RESET = 11.8; // and is back to idle by here
const START = 1.3; // the loop begins once the stage has settled in (opening sequence ends ~1.2 s)
const FAST = 10; // fast pass: the whole run in ~1.1 s
const pc = (t: number) => `${((t / L) * 100).toFixed(3)}%`;

type Box = { x: number; y: number; w: number; h: number };
type Id = 'n1' | 'n2' | 'n3' | 'n4';
type Layout = { W: number; H: number; vertical: boolean; n: Record<Id, Box>; chips: Box[]; brief: Box };

// Horizontal: columns 0 | 196 | 400 | 552 | 748 | 944, rows centred on y = 160.
const HORIZONTAL: Layout = {
  W: 1100, H: 320, vertical: false,
  n: {
    n1: { x: 0, y: 112, w: 156, h: 96 },
    n2: { x: 196, y: 112, w: 156, h: 96 },
    n3: { x: 552, y: 112, w: 156, h: 96 },
    n4: { x: 748, y: 112, w: 156, h: 96 },
  },
  chips: [50, 140, 230].map((y) => ({ x: 400, y, w: 104, h: 40 })),
  brief: { x: 944, y: 82, w: 156, h: 156 },
};
// Vertical: one 280 px column with 40 px between rows.
const VERTICAL: Layout = {
  W: 320, H: 664, vertical: true,
  n: {
    n1: { x: 20, y: 0, w: 280, h: 72 },
    n2: { x: 20, y: 112, w: 280, h: 72 },
    n3: { x: 20, y: 304, w: 280, h: 72 },
    n4: { x: 20, y: 416, w: 280, h: 72 },
  },
  chips: [20, 116, 212].map((x) => ({ x, y: 224, w: 88, h: 40 })),
  brief: { x: 20, y: 528, w: 280, h: 136 },
};

const NODES: { id: Id; title: string; sub: string; icon: LucideIcon; on: number; off: number }[] = [
  { id: 'n1', title: 'Read your site', sub: 'Pages and pricing', icon: FileTextIcon, on: 0.4, off: 1.6 },
  { id: 'n2', title: 'Find competitors', sub: 'Closest competitors', icon: RadarIcon, on: 2.3, off: 3.9 },
  { id: 'n3', title: 'Hear customers', sub: 'Needs and complaints', icon: SearchIcon, on: 5.6, off: 7.4 },
  { id: 'n4', title: 'Rank and plan', sub: 'Actions to take', icon: TargetIcon, on: 8.1, off: 9.3 },
];
const TIPS: Record<Id | 'brief', string> = {
  n1: 'Maps your site, then reads your home, pricing and product pages.',
  n2: 'Names your closest competitors, with the sources it used.',
  n3: 'Reads forum and review threads to learn what customers want and where they are let down.',
  n4: 'Ranks growth opportunities by impact × confidence ÷ effort and builds an action plan for the top three.',
  brief: 'Every idea cites the pages the agent read. Anything uncited is dropped.',
};
const RIVALS = ['Competitor A', 'Competitor B', 'Competitor C'];
const BRIEF_ROWS = [['Flat team pricing', 3], ['Same-day support', 5], ['Calendar sync', 8]] as const;
const BRIEF_ON = 10.0;
const chipOn = (i: number) => 3.9 + i * 0.1;

// ---- geometry ----
const outPt = (b: Box, v: boolean): [number, number] => (v ? [b.x + b.w / 2, b.y + b.h] : [b.x + b.w, b.y + b.h / 2]);
const inPt = (b: Box, v: boolean): [number, number] => (v ? [b.x + b.w / 2, b.y] : [b.x, b.y + b.h / 2]);
function link(a: Box, b: Box, v: boolean) {
  const [x1, y1] = outPt(a, v), [x2, y2] = inPt(b, v);
  const k = v ? (y2 - y1) / 2 : (x2 - x1) / 2; // control points halfway: symmetric S-curves
  return v ? `M${x1} ${y1} C${x1} ${y1 + k} ${x2} ${y2 - k} ${x2} ${y2}` : `M${x1} ${y1} C${x1 + k} ${y1} ${x2 - k} ${y2} ${x2} ${y2}`;
}

// ---- keyframes ----
const IDLE = 'border-color:rgba(11,58,94,.12);background-color:#fff;box-shadow:0 1px 2px rgba(11,58,94,.05),0 8px 24px -12px rgba(11,58,94,.18)';
const ACTIVE = 'border-color:#1D9BF0;background-color:#F4FAFF;box-shadow:0 0 0 4px rgba(29,155,240,.16),0 12px 32px -10px rgba(29,155,240,.45)';
const DONE = 'border-color:rgba(29,155,240,.45);background-color:#fff;box-shadow:0 1px 2px rgba(11,58,94,.05),0 8px 24px -12px rgba(11,58,94,.18)';
const nodeKf = (n: string, on: number, off: number) =>
  `@keyframes ${n}{0%,${pc(on)}{${IDLE}}${pc(on + 0.3)},${pc(off)}{${ACTIVE}}${pc(off + 0.3)},${pc(HOLD)}{${DONE}}${pc(RESET)},100%{${IDLE}}}`;
const POP_OUT = 'opacity:0;transform:translateY(4px) scale(.97)';
const POP_IN = 'opacity:1;transform:none';
const winKf = (n: string, on: number, off = HOLD, move = false) =>
  `@keyframes ${n}{0%,${pc(on)}{${move ? POP_OUT : 'opacity:0'}}${pc(on + 0.3)},${pc(off)}{${move ? POP_IN : 'opacity:1'}}${pc(off + 0.3)},100%{${move ? POP_OUT : 'opacity:0'}}}`;
const barKf = (n: string, on: number, off: number) =>
  `@keyframes ${n}{0%,${pc(on)}{opacity:0;transform:scaleX(0)}${pc(on + 0.2)}{opacity:1;transform:scaleX(.04)}${pc(off)}{opacity:1;transform:scaleX(1)}${pc(off + 0.3)},100%{opacity:0;transform:scaleX(1)}}`;
const packetKf = (n: string, s: number, e: number) =>
  `@keyframes ${n}{0%,${pc(s)}{opacity:0;offset-distance:0%}${pc(s + 0.06)}{opacity:1}${pc(e - 0.06)}{opacity:1}${pc(e)},100%{opacity:0;offset-distance:100%}}`;
// The coloured trace draws in behind the packet, stays lit while the run holds, then fades.
const traceKf = (n: string, s: number, e: number) =>
  `@keyframes ${n}{0%,${pc(s)}{stroke-dashoffset:1;opacity:1}${pc(e)},${pc(HOLD)}{stroke-dashoffset:0;opacity:1}${pc(RESET)},100%{stroke-dashoffset:0;opacity:0}}`;

const STATIC_CSS = `
.wf-node{position:absolute;border:1px solid;border-radius:14px;${IDLE}}
.wf-pop,.wf-check,.wf-dot,.wf-bar{opacity:0}
.wf-bar{transform-origin:left center}
.wf-trace{stroke-dasharray:1;stroke-dashoffset:1}
.wf-pk{position:absolute;left:0;top:0;/* offset-path centres the dot on the line: no margin */width:8px;height:8px;border-radius:9999px;opacity:0;offset-rotate:0deg}
.wf-blue{background:#1D9BF0;box-shadow:0 0 0 3px rgba(29,155,240,.22),0 0 12px 2px rgba(29,155,240,.6)}
.wf-amber{background:#F2A33A;box-shadow:0 0 0 3px rgba(242,163,58,.22),0 0 12px 2px rgba(242,163,58,.6)}
@keyframes wf-enter{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
@keyframes wf-fade{from{opacity:0}to{opacity:1}}
@keyframes wf-tip{from{opacity:0;transform:translate(-50%,calc(-100% + 4px))}to{opacity:1;transform:translate(-50%,-100%)}}
.wf-node:focus-visible{outline:2px solid #1D9BF0;outline-offset:3px}
@keyframes wf-pulse{0%,100%{transform:scale(1)}50%{transform:scale(1.5)}}
.wf-paused *:not([role=tooltip]){animation-play-state:paused!important}
@media (prefers-reduced-motion: reduce){
  .wf *{animation:none!important}
  .wf-node{border-color:rgba(29,155,240,.45)}
  .wf-pop,.wf-check{opacity:1}
  .wf-trace{stroke-dashoffset:0}
  .wf-dot,.wf-pk,.wf-bar{display:none}
}`;

const GRID_BG = {
  backgroundImage: 'radial-gradient(rgba(11,58,94,.13) 1px, transparent 1.2px)',
  backgroundSize: '24px 24px',
  maskImage: 'radial-gradient(ellipse 62% 70% at 50% 50%, #000 35%, transparent 100%)',
  WebkitMaskImage: 'radial-gradient(ellipse 62% 70% at 50% 50%, #000 35%, transparent 100%)',
} as const;

function Status({ id }: { id: Id }) {
  return (
    <span className="relative size-4 shrink-0">
      <span className="wf-dot absolute inset-0 m-auto size-2 rounded-full bg-[#1D9BF0]" style={{ animation: `wf-dot-${id} ${L}s ease-in-out ${START}s infinite, wf-pulse .9s ease-in-out infinite` }} />
      <CheckIcon strokeWidth={2.5} className="wf-check absolute inset-0 size-4 text-[#1D9BF0]" style={{ animation: `wf-ck-${id} ${L}s ease-in-out ${START}s infinite` }} />
    </span>
  );
}

type Props = {
  /** Domain the visitor typed; shown in step 1 so the demo is about their company. */
  domain?: string;
  /** When true, race through one run (~1.1 s) and then call onFastDone. */
  fast?: boolean;
  onFastDone?: () => void;
};

export default function WorkflowHero({ domain, fast = false, onFastDone }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [inView, setInView] = useState(true);
  const [tip, setTip] = useState<Id | 'brief' | null>(null);
  const doneRef = useRef(onFastDone);
  doneRef.current = onFastDone;

  // Fast pass: jump every loop animation to the start of the run and play it 10x, then hand over.
  useEffect(() => {
    if (!fast) return;
    const el = root.current;
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) { doneRef.current?.(); return; }
    setTip(null);
    for (const a of el.getAnimations({ subtree: true })) {
      const name = (a as CSSAnimation).animationName ?? '';
      if (!name.startsWith('wf-') || ['wf-enter', 'wf-fade', 'wf-pulse', 'wf-tip'].includes(name)) continue;
      a.currentTime = START * 1000;
      a.playbackRate = FAST;
      a.play();
    }
    const t = setTimeout(() => doneRef.current?.(), (HOLD / FAST) * 1000 + 150);
    return () => clearTimeout(t);
  }, [fast]);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { threshold: 0.1 });
    ro.observe(el); io.observe(el);
    return () => { ro.disconnect(); io.disconnect(); };
  }, []);

  const lay = w && w < 860 ? VERTICAL : HORIZONTAL;
  const v = lay.vertical;
  const scale = w ? Math.min(1, w / lay.W) : 1;
  const anim = (name: string, timing = 'ease-in-out') => `${name} ${L}s ${timing} ${START}s infinite`;
  const enter = (i: number) => `wf-enter .5s cubic-bezier(.22,1,.36,1) ${(0.9 + i * 0.07).toFixed(2)}s both`;
  const paused = !fast && (!inView || tip !== null);
  const sub1 = domain ? `Reading ${domain}` : NODES[0].sub;
  const hoverProps = (id: Id | 'brief') => ({
    tabIndex: 0,
    'aria-describedby': tip === id ? `wf-tip-${id}` : undefined,
    onMouseEnter: () => setTip(id), onMouseLeave: () => setTip(null),
    onFocus: () => setTip(id), onBlur: () => setTip(null),
  });
  const tipBox = tip === null ? null : tip === 'brief' ? lay.brief : lay.n[tip];

  const edges: { id: string; d: string; a: Box; b: Box; s: number; e: number; c: 'blue' | 'amber' }[] = [
    { id: 'e1', a: lay.n.n1, b: lay.n.n2, s: 1.6, e: 2.3, c: 'blue' as const },
    ...lay.chips.map((c, i) => ({ id: `e2${i}`, a: lay.n.n2, b: c, s: 3.2, e: 3.9, c: 'blue' as const })),
    ...lay.chips.map((c, i) => ({ id: `e3${i}`, a: c, b: lay.n.n3, s: 4.6 + i * 0.1, e: 5.5 + i * 0.1, c: 'amber' as const })),
    { id: 'e4', a: lay.n.n3, b: lay.n.n4, s: 7.4, e: 8.1, c: 'blue' as const },
    { id: 'e5', a: lay.n.n4, b: lay.brief, s: 9.3, e: 10.0, c: 'blue' as const },
  ].map((e) => ({ ...e, d: link(e.a, e.b, v) }));

  // Connection points (deduplicated): where each edge meets a box.
  const ports = [...new Map(edges.flatMap((e) => [outPt(e.a, v), inPt(e.b, v)]).map((p) => [p.join(), p])).values()];

  const css = [
    STATIC_CSS,
    ...NODES.flatMap((n) => [
      nodeKf(`wf-${n.id}`, n.on, n.off),
      winKf(`wf-dot-${n.id}`, n.on, n.off),
      winKf(`wf-ck-${n.id}`, n.off + 0.2),
      barKf(`wf-bar-${n.id}`, n.on, n.off),
    ]),
    ...edges.flatMap((e) => [packetKf(`wf-pk-${e.id}`, e.s, e.e), traceKf(`wf-tr-${e.id}`, e.s, e.e)]),
    ...RIVALS.map((_, i) => winKf(`wf-chip-${i}`, chipOn(i), HOLD, true)),
    winKf('wf-brief', BRIEF_ON, HOLD, true),
    ...BRIEF_ROWS.map((_, i) => winKf(`wf-row-${i}`, BRIEF_ON + 0.25 + i * 0.2, HOLD, true)),
  ].join('\n');

  return (
    <div
      ref={root}
      role="group"
      aria-label="Animated diagram of one run: read your site, find competitors, learn what customers want, rank growth opportunities and plan actions, then a cited growth brief. Focus a step to see what it does."
      className={`wf relative w-full ${paused ? 'wf-paused' : ''}`}
      style={{ height: w ? Math.round(lay.H * scale) : 320 }}
    >
      {/* Canvas dot grid in place of a card: fades out toward the edges */}
      <div aria-hidden className="pointer-events-none absolute -inset-x-6 -inset-y-10" style={{ ...GRID_BG, animation: 'wf-fade .8s ease-out .85s both' }} />

      {w > 0 && (
        <div className="relative mx-auto" style={{ width: Math.round(lay.W * scale), height: Math.round(lay.H * scale) }}>
          <div className="absolute top-0 left-0" style={{ width: lay.W, height: lay.H, transform: scale === 1 ? undefined : `scale(${scale})`, transformOrigin: 'top left' }}>
            <style>{css}</style>

            {/* Edges: a pale rail, and a coloured trace that draws in behind each packet */}
            <svg aria-hidden width={lay.W} height={lay.H} className="absolute inset-0 overflow-visible" style={{ animation: 'wf-fade .6s ease-out .85s both' }}>
              {edges.map((e) => <path key={e.id} d={e.d} fill="none" stroke="#C9E6F8" strokeWidth={2} />)}
              {edges.map((e) => (
                <path key={`t${e.id}`} d={e.d} pathLength={1} fill="none" className="wf-trace" stroke={e.c === 'amber' ? '#F2A33A' : '#1D9BF0'} strokeWidth={2} style={{ animation: anim(`wf-tr-${e.id}`, 'linear') }} />
              ))}
            </svg>

            {/* Placeholders for the rivals and the brief, so no edge ever ends in empty space */}
            {lay.chips.map((b, i) => (
              <div aria-hidden key={`ph${i}`} className="absolute rounded-xl border border-dashed border-[#A9D8F6] bg-white/40" style={{ left: b.x, top: b.y, width: b.w, height: b.h, animation: 'wf-fade .6s ease-out 1.1s both' }} />
            ))}
            <div aria-hidden className="absolute rounded-[14px] border border-dashed border-[#A9D8F6] bg-white/40" style={{ left: lay.brief.x, top: lay.brief.y, width: lay.brief.w, height: lay.brief.h, animation: 'wf-fade .6s ease-out 1.2s both' }} />

            {/* Steps */}
            {NODES.map((n, i) => {
              const b = lay.n[n.id];
              return (
                <div key={n.id} {...hoverProps(n.id)} aria-label={`${n.title}: ${n.id === 'n1' ? sub1 : n.sub}`} className="wf-node cursor-default overflow-hidden" style={{ left: b.x, top: b.y, width: b.w, height: b.h, animation: `${anim(`wf-${n.id}`)}, ${enter(i)}` }}>
                  {v ? (
                    <div className="flex h-full items-center gap-3 px-3.5">
                      <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-[#EAF6FE] text-[#0B6DB7]"><n.icon className="size-[18px]" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-[family-name:var(--font-display)] text-[15px] leading-5 font-semibold text-[#0A1F33]">{n.title}</span>
                        <span className="block truncate text-xs leading-4 text-[#0A1F33]/55">{n.id === 'n1' ? sub1 : n.sub}</span>
                      </span>
                      <Status id={n.id} />
                    </div>
                  ) : (
                    <div className="flex h-full flex-col px-3 pt-3">
                      <div className="flex items-center justify-between">
                        <span className="grid size-7 place-items-center rounded-lg bg-[#EAF6FE] text-[#0B6DB7]"><n.icon className="size-4" /></span>
                        <span className="flex items-center gap-1.5">
                          <span className="font-[family-name:var(--font-mono)] text-[10px] leading-none text-[#0A1F33]/40">0{i + 1}</span>
                          <Status id={n.id} />
                        </span>
                      </div>
                      <span className="mt-2.5 font-[family-name:var(--font-display)] text-sm leading-[18px] font-semibold whitespace-nowrap text-[#0A1F33]">{n.title}</span>
                      <span className="mt-0.5 truncate text-xs leading-4 whitespace-nowrap text-[#0A1F33]/55">{n.id === 'n1' ? sub1 : n.sub}</span>
                    </div>
                  )}
                  {/* Progress while the step is running */}
                  <span className="wf-bar absolute right-3 bottom-0 left-3 h-[2px] rounded-full bg-[#1D9BF0]" style={{ animation: anim(`wf-bar-${n.id}`, 'linear') }} />
                </div>
              );
            })}

            {/* Rivals, researched in parallel */}
            {lay.chips.map((b, i) => (
              <div key={i} className="wf-pop absolute flex items-center justify-center gap-2 rounded-xl border border-[#0B3A5E]/12 bg-white text-[13px] font-medium text-[#0A1F33] shadow-[0_1px_2px_rgba(11,58,94,.05),0_8px_20px_-12px_rgba(11,58,94,.2)]" style={{ left: b.x, top: b.y, width: b.w, height: b.h, animation: anim(`wf-chip-${i}`) }}>
                <span className="size-1.5 rounded-full bg-[#F2A33A]" />
                {RIVALS[i]}
              </div>
            ))}

            {/* Cited brief */}
            <div {...hoverProps('brief')} aria-label="Cited brief" className="wf-pop absolute cursor-default rounded-[14px] border border-[#0B3A5E]/12 bg-white px-3.5 py-3 outline-none focus-visible:ring-2 focus-visible:ring-[#1D9BF0] shadow-[0_1px_2px_rgba(11,58,94,.05),0_18px_40px_-18px_rgba(11,58,94,.4)]" style={{ left: lay.brief.x, top: lay.brief.y, width: lay.brief.w, height: lay.brief.h, animation: anim('wf-brief') }}>
              <div className="flex items-center justify-between">
                <span className="font-[family-name:var(--font-mono)] text-[10px] leading-none tracking-wider text-[#0A1F33]/50 uppercase">Cited brief</span>
                <FileTextIcon className="size-3.5 text-[#1D9BF0]" />
              </div>
              <ul className={v ? 'mt-3 space-y-2' : 'mt-3.5 space-y-3'}>
                {BRIEF_ROWS.map(([t, n], i) => (
                  <li key={t} className="wf-pop flex items-center justify-between gap-2 text-xs leading-4 text-[#0A1F33]" style={{ animation: anim(`wf-row-${i}`) }}>
                    <span className="truncate">{t}</span>
                    <sup className="top-0 inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded bg-[#1D9BF0]/12 px-1 font-[family-name:var(--font-mono)] text-[10px] text-[#0B6DB7] ring-1 ring-[#1D9BF0]/30">{n}</sup>
                  </li>
                ))}
              </ul>
              {!v && <div className="absolute right-3.5 bottom-3 left-3.5 border-t border-[#0B3A5E]/8 pt-2 font-[family-name:var(--font-mono)] text-[10px] leading-none text-[#0A1F33]/45">3 ideas · 9 sources</div>}
            </div>

            {/* Connection points, drawn above boxes so they sit on the border */}
            <svg aria-hidden width={lay.W} height={lay.H} className="pointer-events-none absolute inset-0 overflow-visible" style={{ animation: 'wf-fade .6s ease-out .85s both' }}>
              {ports.map(([x, y]) => <circle key={`${x},${y}`} cx={x} cy={y} r={3.5} fill="#fff" stroke="#9CD3F5" strokeWidth={1.5} />)}
            </svg>

            {/* What this step really does (hover or focus pauses the loop) */}
            {tip && tipBox && (
              <div
                id={`wf-tip-${tip}`}
                role="tooltip"
                className="pointer-events-none absolute z-20 w-[232px] rounded-lg bg-[#0A1F33] px-3 py-2 text-xs leading-[18px] text-white shadow-[0_12px_30px_-10px_rgba(10,31,51,.6)]"
                style={{ left: Math.min(Math.max(tipBox.x + tipBox.w / 2, 120), lay.W - 120), top: tipBox.y - 10, transform: 'translate(-50%,-100%)', animation: 'wf-tip .15s ease-out both' }}
              >
                {TIPS[tip]}
              </div>
            )}

            {/* Packets */}
            {edges.map((e) => (
              <span aria-hidden key={e.id} className={`wf-pk ${e.c === 'amber' ? 'wf-amber' : 'wf-blue'}`} style={{ offsetPath: `path("${e.d}")`, animation: anim(`wf-pk-${e.id}`, 'linear') }} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
