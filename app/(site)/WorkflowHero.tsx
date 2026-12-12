'use client';
// Scripted loop of the real pipeline: read site → find rivals (fan-out) → mine complaints → rank & plan → cited brief.
// Pure CSS keyframes on one shared 12 s timeline, so every element stays in sync. No animation library.
import { useEffect, useRef, useState } from 'react';
import { CheckIcon, FileTextIcon, RadarIcon, SearchIcon, TargetIcon, type LucideIcon } from 'lucide-react';

const L = 12; // loop length, seconds
const HOLD = 11.4; // everything stays "done" until here
const RESET = 11.9; // and is back to idle by here
const pc = (t: number) => `${((t / L) * 100).toFixed(3)}%`;

type Box = { x: number; y: number; w: number; h: number };
type Layout = { W: number; H: number; vertical: boolean; n: Record<'n1' | 'n2' | 'n3' | 'n4', Box>; chips: Box[]; brief: Box };

const HORIZONTAL: Layout = {
  W: 1200, H: 360, vertical: false,
  n: { n1: { x: 10, y: 134, w: 178, h: 92 }, n2: { x: 232, y: 134, w: 178, h: 92 }, n3: { x: 600, y: 134, w: 178, h: 92 }, n4: { x: 822, y: 134, w: 178, h: 92 } },
  chips: [58, 158, 258].map((y) => ({ x: 454, y, w: 116, h: 44 })),
  brief: { x: 1044, y: 90, w: 150, h: 180 },
};
const VERTICAL: Layout = {
  W: 300, H: 650, vertical: true,
  n: { n1: { x: 20, y: 0, w: 260, h: 72 }, n2: { x: 20, y: 112, w: 260, h: 72 }, n3: { x: 20, y: 304, w: 260, h: 72 }, n4: { x: 20, y: 416, w: 260, h: 72 } },
  chips: [10, 106, 202].map((x) => ({ x, y: 224, w: 88, h: 40 })),
  brief: { x: 20, y: 528, w: 260, h: 122 },
};

const NODES: { id: 'n1' | 'n2' | 'n3' | 'n4'; title: string; sub: string; icon: LucideIcon; on: number; off: number }[] = [
  { id: 'n1', title: 'Read your site', sub: 'Pages and pricing', icon: FileTextIcon, on: 0.4, off: 1.6 },
  { id: 'n2', title: 'Find rivals', sub: 'Closest competitors', icon: RadarIcon, on: 2.3, off: 3.9 },
  { id: 'n3', title: 'Mine complaints', sub: 'Forums and reviews', icon: SearchIcon, on: 5.6, off: 7.4 },
  { id: 'n4', title: 'Rank and plan', sub: 'Impact vs effort', icon: TargetIcon, on: 8.1, off: 9.3 },
];
const RIVALS = ['Rival A', 'Rival B', 'Rival C'];
const BRIEF_ROWS = [['Flat-price team plan', 3], ['Same-day support', 5], ['Calendar integration', 8]] as const;

// ---- geometry helpers ----
const out = (b: Box, v: boolean): [number, number] => (v ? [b.x + b.w / 2, b.y + b.h] : [b.x + b.w, b.y + b.h / 2]);
const into = (b: Box, v: boolean): [number, number] => (v ? [b.x + b.w / 2, b.y] : [b.x, b.y + b.h / 2]);
function link(a: Box, b: Box, v: boolean) {
  const [x1, y1] = out(a, v), [x2, y2] = into(b, v);
  return v ? `M${x1} ${y1} C${x1} ${y1 + 30} ${x2} ${y2 - 30} ${x2} ${y2}` : `M${x1} ${y1} C${x1 + 30} ${y1} ${x2 - 30} ${y2} ${x2} ${y2}`;
}

// ---- keyframes ----
const IDLE = 'border-color:rgba(11,58,94,.14);background-color:#fff;box-shadow:0 1px 2px rgba(11,58,94,.06)';
const ACTIVE = 'border-color:#1D9BF0;background-color:#EAF6FE;box-shadow:0 0 0 6px rgba(29,155,240,.18)';
const DONE = 'border-color:rgba(29,155,240,.5);background-color:#fff;box-shadow:0 1px 2px rgba(11,58,94,.06)';
const nodeKf = (n: string, on: number, off: number) =>
  `@keyframes ${n}{0%,${pc(on)}{${IDLE}}${pc(on + 0.3)},${pc(off)}{${ACTIVE}}${pc(off + 0.3)},${pc(HOLD)}{${DONE}}${pc(RESET)},100%{${IDLE}}}`;
const winKf = (n: string, on: number, off = HOLD, move = false) =>
  `@keyframes ${n}{0%,${pc(on)}{opacity:0${move ? ';transform:translateY(6px) scale(.96)' : ''}}${pc(on + 0.3)},${pc(off)}{opacity:1${move ? ';transform:none' : ''}}${pc(RESET)},100%{opacity:0${move ? ';transform:translateY(6px) scale(.96)' : ''}}}`;
const packetKf = (n: string, s: number, e: number) =>
  `@keyframes ${n}{0%,${pc(s)}{opacity:0;offset-distance:0%}${pc(s + 0.05)}{opacity:1}${pc(e)}{opacity:1;offset-distance:100%}${pc(e + 0.05)},100%{opacity:0;offset-distance:100%}}`;

const STATIC_CSS = `
.wf-node{position:absolute;border:1px solid;border-radius:16px;padding:12px 14px;${IDLE}}
.wf-pop{opacity:0}
.wf-check{opacity:0}.wf-dot{opacity:0}
.wf-pk{position:absolute;left:0;top:0;width:10px;height:10px;margin:-5px 0 0 -5px;border-radius:9999px;opacity:0;offset-rotate:0deg}
.wf-blue{background:#1D9BF0;box-shadow:0 0 0 4px rgba(29,155,240,.25),0 0 14px 2px rgba(29,155,240,.55)}
.wf-amber{background:#F2A33A;box-shadow:0 0 0 4px rgba(242,163,58,.25),0 0 14px 2px rgba(242,163,58,.55)}
@keyframes wf-pulse{0%,100%{transform:scale(1)}50%{transform:scale(1.6)}}
.wf-paused *{animation-play-state:paused!important}
@media (prefers-reduced-motion: reduce){
  .wf *{animation:none!important}
  .wf-node{border-color:rgba(29,155,240,.5)}
  .wf-pop,.wf-check{opacity:1}
  .wf-dot,.wf-pk{display:none}
}`;

export default function WorkflowHero() {
  const root = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [playing, setPlaying] = useState(true);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    const io = new IntersectionObserver(([e]) => setPlaying(e.isIntersecting), { threshold: 0.1 });
    ro.observe(el); io.observe(el);
    return () => { ro.disconnect(); io.disconnect(); };
  }, []);

  const lay = w && w < 640 ? VERTICAL : HORIZONTAL;
  const v = lay.vertical;
  const scale = w ? Math.min(1, w / lay.W) : 1;
  const a = (name: string, timing = 'ease-in-out') => `${name} ${L}s ${timing} infinite`;

  // Edges (id, path, window, colour)
  const edges: { id: string; d: string; s: number; e: number; c: 'blue' | 'amber' }[] = [
    { id: 'e1', d: link(lay.n.n1, lay.n.n2, v), s: 1.6, e: 2.3, c: 'blue' },
    ...lay.chips.map((c, i) => ({ id: `e2${i}`, d: link(lay.n.n2, c, v), s: 3.2, e: 3.9, c: 'blue' as const })),
    ...lay.chips.map((c, i) => ({ id: `e3${i}`, d: link(c, lay.n.n3, v), s: 4.6 + i * 0.1, e: 5.5 + i * 0.1, c: 'amber' as const })),
    { id: 'e4', d: link(lay.n.n3, lay.n.n4, v), s: 7.4, e: 8.1, c: 'blue' },
    { id: 'e5', d: link(lay.n.n4, lay.brief, v), s: 9.3, e: 10.0, c: 'blue' },
  ];
  const chipOn = (i: number) => 3.9 + i * 0.1;
  const briefOn = 10.0;

  const css = [
    STATIC_CSS,
    ...NODES.flatMap((n) => [nodeKf(`wf-${n.id}`, n.on, n.off), winKf(`wf-dot-${n.id}`, n.on, n.off + 0.3), winKf(`wf-ck-${n.id}`, n.off + 0.3)]),
    ...edges.map((e) => packetKf(`wf-pk-${e.id}`, e.s, e.e)),
    ...RIVALS.map((_, i) => winKf(`wf-chip-${i}`, chipOn(i), HOLD, true)),
    winKf('wf-brief', briefOn, HOLD, true),
    ...BRIEF_ROWS.map((_, i) => winKf(`wf-row-${i}`, briefOn + 0.2 + i * 0.2, HOLD, true)),
  ].join('\n');

  return (
    <div
      ref={root}
      role="img"
      aria-label="Animated diagram of one run: read your site, find rivals, mine their customers' complaints, rank ideas and plan, then a cited brief."
      className={`wf w-full ${playing ? '' : 'wf-paused'}`}
      style={{ height: w ? lay.H * scale : 360 }}
    >
      {w > 0 && (
        <div aria-hidden style={{ width: lay.W, height: lay.H, transform: `scale(${scale})`, transformOrigin: 'top left', position: 'relative' }}>
          <style>{css}</style>

          {/* Static edges */}
          <svg width={lay.W} height={lay.H} className="absolute inset-0">
            {edges.map((e) => <path key={e.id} d={e.d} fill="none" stroke="#9CD3F5" strokeWidth={2} strokeLinecap="round" />)}
          </svg>

          {/* Steps */}
          {NODES.map((n) => {
            const b = lay.n[n.id];
            return (
              <div key={n.id} className="wf-node" style={{ left: b.x, top: b.y, width: b.w, height: b.h, animation: a(`wf-${n.id}`) }}>
                <div className="flex items-center gap-2">
                  <n.icon className="size-4 shrink-0 text-[#0B3A5E]" />
                  <span className="font-[family-name:var(--font-display)] whitespace-nowrap text-sm font-semibold text-[#0A1F33]">{n.title}</span>
                  <span className="relative ml-auto size-4 shrink-0">
                    <span className="wf-dot absolute inset-0 m-auto size-2 rounded-full bg-[#1D9BF0]" style={{ animation: `${a(`wf-dot-${n.id}`)}, wf-pulse 0.9s ease-in-out infinite` }} />
                    <CheckIcon className="wf-check absolute inset-0 size-4 text-[#1D9BF0]" style={{ animation: a(`wf-ck-${n.id}`) }} />
                  </span>
                </div>
                <p className="mt-2 text-xs text-[#0A1F33]/60">{n.sub}</p>
              </div>
            );
          })}

          {/* Rival chips (parallel fan-out) */}
          {lay.chips.map((b, i) => (
            <div key={i} className="wf-pop absolute flex items-center justify-center gap-2 rounded-xl border border-[#0B3A5E]/14 bg-white text-sm shadow-sm" style={{ left: b.x, top: b.y, width: b.w, height: b.h, animation: a(`wf-chip-${i}`) }}>
              <span className="size-2 rounded-full bg-[#F2A33A]" />
              {RIVALS[i]}
            </div>
          ))}

          {/* Placeholder for the brief, so the last edge never ends in empty space */}
          <div className="absolute rounded-2xl border border-dashed border-[#9CD3F5]" style={{ left: lay.brief.x, top: lay.brief.y, width: lay.brief.w, height: lay.brief.h }} />

          {/* Cited brief */}
          <div className="wf-pop absolute rounded-2xl border border-[#0B3A5E]/14 bg-white p-3 shadow-[0_18px_40px_-16px_rgba(11,58,94,0.45)]" style={{ left: lay.brief.x, top: lay.brief.y, width: lay.brief.w, height: lay.brief.h, animation: a('wf-brief') }}>
            <p className="font-[family-name:var(--font-mono)] text-[10px] tracking-wide text-[#0A1F33]/50 uppercase">Cited brief</p>
            <ul className="mt-2 space-y-2">
              {BRIEF_ROWS.map(([t, n], i) => (
                <li key={t} className="wf-pop flex items-center justify-between gap-1 text-[11px] leading-tight" style={{ animation: a(`wf-row-${i}`) }}>
                  <span className="truncate">{t}</span>
                  <sup className="inline-flex h-4 min-w-4 items-center justify-center rounded bg-[#1D9BF0]/12 px-1 font-[family-name:var(--font-mono)] text-[10px] text-[#0B6DB7] ring-1 ring-[#1D9BF0]/30">{n}</sup>
                </li>
              ))}
            </ul>
          </div>

          {/* Packets */}
          {edges.map((e) => (
            <span key={e.id} className={`wf-pk ${e.c === 'amber' ? 'wf-amber' : 'wf-blue'}`} style={{ offsetPath: `path("${e.d}")`, animation: a(`wf-pk-${e.id}`, 'linear') }} />
          ))}
        </div>
      )}
    </div>
  );
}
