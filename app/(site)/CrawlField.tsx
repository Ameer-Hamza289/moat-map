// Ambient "live crawl" around the hero: mini pages of the source types a run reads.
// A beam scans each page, one line lights up as a finding is extracted, and a packet
// flies toward the centre (the input). Pure CSS, one 6 s cycle per page, staggered.
import type { CSSProperties } from 'react';

type Page = {
  url: string; side: 'l' | 'r'; x: string; y: number; tilt: number; delay: number;
  hit: number; kind: 'complaint' | 'price' | 'launch'; tag: string; lines: number[];
};

const PAGES: Page[] = [
  { url: 'reddit.com/r/SaaS', side: 'l', x: '3%', y: 40, tilt: 14, delay: 0, hit: 2, kind: 'complaint', tag: 'slow support', lines: [82, 64, 90, 55] },
  { url: 'rival-b.com/pricing', side: 'l', x: '7%', y: 230, tilt: 10, delay: 2.1, hit: 1, kind: 'price', tag: '$12 → $15 / seat', lines: [70, 88, 60, 76] },
  { url: 'g2.com/reviews', side: 'l', x: '2%', y: 420, tilt: 16, delay: 4.2, hit: 3, kind: 'complaint', tag: 'no calendar sync', lines: [66, 84, 72, 92] },
  { url: 'news.ycombinator.com', side: 'r', x: '3%', y: 70, tilt: -14, delay: 1.0, hit: 1, kind: 'launch', tag: 'AI notes shipped', lines: [88, 74, 58, 80] },
  { url: 'trustpilot.com/review', side: 'r', x: '7%', y: 260, tilt: -10, delay: 3.1, hit: 2, kind: 'complaint', tag: 'seat price jumps', lines: [60, 82, 94, 68] },
  { url: 'rival-a.com/changelog', side: 'r', x: '2%', y: 450, tilt: -16, delay: 5.2, hit: 0, kind: 'launch', tag: 'new team plan', lines: [92, 70, 64, 86] },
];

const CYCLE = 6;
const COLOR = { complaint: '#F2A33A', price: '#1D9BF0', launch: '#1D9BF0' } as const;
const TINT = { complaint: 'rgba(242,163,58,.18)', price: 'rgba(29,155,240,.14)', launch: 'rgba(29,155,240,.14)' } as const;
const W = 196, H = 132;

const CSS = `
@keyframes cf-float{0%,100%{translate:0 0}50%{translate:0 -10px}}
@keyframes cf-beam{0%,6%{top:22px;opacity:0}10%{opacity:1}38%{top:${H - 6}px;opacity:1}44%,100%{top:${H - 6}px;opacity:0}}
@keyframes cf-hit{0%,24%{background-color:rgba(11,58,94,.08)}30%,82%{background-color:var(--hit)}90%,100%{background-color:rgba(11,58,94,.08)}}
@keyframes cf-tag{0%,28%{opacity:0;transform:translateY(4px) scale(.96)}34%,80%{opacity:1;transform:none}88%,100%{opacity:0;transform:translateY(-4px)}}
@keyframes cf-pk{0%,40%{offset-distance:0%;opacity:0}44%{opacity:1}64%{offset-distance:100%;opacity:1}68%,100%{offset-distance:100%;opacity:0}}
@keyframes cf-link{0%,38%{stroke-dashoffset:1;opacity:.9}62%,76%{stroke-dashoffset:0;opacity:.9}90%,100%{stroke-dashoffset:0;opacity:0}}
.cf-page{animation:cf-float 7s ease-in-out infinite}
@media (prefers-reduced-motion: reduce){
  .cf *, .cf-page{animation:none!important}
  .cf-beam,.cf-pk{display:none}
  .cf-tag{opacity:1!important}
  .cf-hit{background-color:var(--hit)!important}
}`;

export default function CrawlField() {
  return (
    <div aria-hidden className="cf pointer-events-none absolute inset-x-0 top-24 hidden h-[620px] xl:block">
      <style>{CSS}</style>
      {PAGES.map((p) => {
        const anim = (name: string, timing = 'ease-in-out') => `${name} ${CYCLE}s ${timing} ${p.delay}s infinite`;
        const inward = p.side === 'l' ? 1 : -1;
        // Link from the page's inner edge toward the centre of the hero.
        const sx = p.side === 'l' ? W : 0, sy = H / 2;
        const ex = sx + inward * 150, ey = sy + (p.y < 200 ? 60 : p.y > 380 ? -60 : 0);
        const d = `M${sx} ${sy} C${sx + inward * 70} ${sy} ${ex - inward * 70} ${ey} ${ex} ${ey}`;
        const pos: CSSProperties = { top: p.y, [p.side === 'l' ? 'left' : 'right']: p.x, width: W, height: H };
        return (
          <div key={p.url} className="cf-page absolute [perspective:900px]" style={{ ...pos, animationDelay: `${-p.delay}s` }}>
            {/* link + packet toward the centre */}
            <svg className="absolute top-0 left-0 overflow-visible" width={W} height={H}>
              <path d={d} fill="none" stroke="#C9E6F8" strokeWidth={1.5} strokeDasharray="3 4" />
              <path d={d} pathLength={1} fill="none" stroke={COLOR[p.kind]} strokeWidth={1.5} strokeDasharray={1} style={{ strokeDashoffset: 1, animation: anim('cf-link', 'linear') }} />
            </svg>
            <span
              className="cf-pk absolute top-0 left-0 -mt-1 -ml-1 size-2 rounded-full"
              style={{ background: COLOR[p.kind], boxShadow: `0 0 0 3px ${TINT[p.kind]}, 0 0 12px 2px ${COLOR[p.kind]}`, offsetPath: `path("${d}")`, offsetRotate: '0deg', opacity: 0, animation: anim('cf-pk', 'linear') }}
            />

            {/* the page itself, tilted toward the centre */}
            <div
              className="relative size-full overflow-hidden rounded-xl border border-[#0B3A5E]/10 bg-white/85 shadow-[0_18px_40px_-20px_rgba(11,58,94,.45)] backdrop-blur-sm"
              style={{ transform: `rotateY(${p.tilt}deg)`, transformOrigin: p.side === 'l' ? 'right center' : 'left center' }}
            >
              <div className="flex items-center gap-1.5 border-b border-[#0B3A5E]/8 px-2.5 py-1.5">
                <span className="size-1.5 rounded-full bg-[#0B3A5E]/15" /><span className="size-1.5 rounded-full bg-[#0B3A5E]/15" />
                <span className="ml-1 truncate font-[family-name:var(--font-mono)] text-[9.5px] text-[#0A1F33]/50">{p.url}</span>
              </div>
              <div className="space-y-2 px-2.5 pt-2.5">
                {p.lines.map((w, i) => (
                  <span
                    key={i}
                    className={`block h-[7px] rounded-full ${i === p.hit ? 'cf-hit' : ''}`}
                    style={{ width: `${w}%`, backgroundColor: 'rgba(11,58,94,.08)', ...(i === p.hit ? { ['--hit' as string]: TINT[p.kind], animation: anim('cf-hit') } : {}) }}
                  />
                ))}
              </div>
              {/* scan beam */}
              <span className="cf-beam absolute inset-x-0 h-6 -translate-y-1/2" style={{ background: 'linear-gradient(to bottom, transparent, rgba(29,155,240,.22) 60%, rgba(29,155,240,.55) 92%, transparent)', opacity: 0, animation: anim('cf-beam', 'linear') }} />
              {/* extracted finding */}
              <span
                className="cf-tag absolute right-2 bottom-2 left-2 truncate rounded-md px-2 py-1 font-[family-name:var(--font-mono)] text-[10px] text-[#0A1F33] ring-1"
                style={{ background: '#fff', ['--tw-ring-color' as string]: TINT[p.kind], opacity: 0, animation: anim('cf-tag') }}
              >
                <span style={{ color: COLOR[p.kind] }}>{p.kind}</span> · {p.tag}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
