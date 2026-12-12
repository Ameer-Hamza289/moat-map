import { ArrowRightIcon, CheckIcon, FileTextIcon, MinusIcon, PlusIcon, RadarIcon, SearchIcon, TargetIcon, XIcon } from 'lucide-react';
import { APP_NAME } from '@/lib/config';
import Hero from './Hero';
import Nav from './Nav';
import { Bar, Reveal, ScrollDarken } from './motion';

const display = 'font-[family-name:var(--font-display)] tracking-tight';
const mono = 'font-[family-name:var(--font-mono)]';
const card = 'rounded-2xl border border-[#0B3A5E]/10 bg-white';
const label = `${mono} text-[11px] uppercase tracking-wider text-[#0B6DB7]`;

/** The signature: every claim in the product carries a numbered source chip. */
function Chip({ n }: { n: number }) {
  return (
    <sup className={`${mono} top-0 mx-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded bg-[#1D9BF0]/12 px-1 text-[10px] font-medium text-[#0B6DB7] ring-1 ring-[#1D9BF0]/30`}>
      {n}
    </sup>
  );
}

/** Two-tone section heading: a statement, then a lighter line that explains it. */
function Heading({ id, eyebrow, title, sub }: { id?: string; eyebrow: string; title: string; sub: string }) {
  return (
    <Reveal>
      <p id={id ? `${id}-label` : undefined} className={label}>{eyebrow}</p>
      <h2 className={`${display} mt-3 max-w-3xl text-3xl leading-[1.1] font-semibold sm:text-[2.75rem]`}>
        {title} <span className="text-[#0A1F33]/35">{sub}</span>
      </h2>
    </Reveal>
  );
}

const OLOSTEP = ['Maps', 'Scrapes', 'Searches', 'Answers', 'llm_extract'];

const MESS = [
  { t: 'G2 reviews', tag: 'copied by hand', x: '6%', y: '10%' },
  { t: 'Reddit threads', tag: 'no link kept', x: '52%', y: '4%' },
  { t: 'Rival pricing pages', tag: 'out of date', x: '30%', y: '36%' },
  { t: 'Spreadsheet', tag: null, x: '2%', y: '62%' },
  { t: 'Notes doc', tag: 'which source?', x: '58%', y: '58%' },
  { t: 'Launch news', tag: null, x: '30%', y: '82%' },
];

const STEPS = [
  { icon: FileTextIcon, title: 'Read your site', text: 'Profiles what you sell, who it is for and what it costs.', api: 'olostep · maps + scrapes' },
  { icon: RadarIcon, title: 'Find rivals', text: 'Picks your closest competitors and reads their pricing and launches.', api: 'olostep · answers' },
  { icon: SearchIcon, title: 'Mine complaints', text: 'Finds what their customers, and yours, dislike, in forums and reviews.', api: 'olostep · searches' },
  { icon: TargetIcon, title: 'Rank and plan', text: 'Scores ideas by impact, confidence and effort, then plans the top three.', api: 'your LLM · from cited data' },
];

const IDEAS = [
  { t: 'Flat team pricing', score: 0.92, n: 3 },
  { t: 'Same-day support', score: 0.74, n: 5 },
  { t: 'Calendar sync', score: 0.51, n: 8 },
];

const FAQ = [
  ['What does Olostep do here?', 'All the web work. Maps lists your pages, Scrapes reads them, Answers finds your competitors, and Searches pulls forum and review threads with their text. The language model only reads what Olostep returns and writes the brief.'],
  ['How much does a run cost?', 'About 120 Olostep credits for a full strategy run, with a hard cap of 250. The app shows the running total as it works.'],
  ['What data does it read?', 'Public pages only: your site, your competitors’ sites, and public forum and review pages. No logins, no private data.'],
  ['Is anything saved?', 'The last run for each site is kept on the server, so the next run can show what changed: new launches, price moves and new complaints.'],
  ['How long does it take?', 'Two to four minutes. You can watch each step as it happens and stop at any time.'],
] as const;

export default function Landing() {
  return (
    <>
      <Nav name={APP_NAME} />
      <Hero />

      {/* Proof strip: what powers it, and the honest numbers */}
      <section aria-label="What powers a run" className="border-y border-[#0B3A5E]/8 bg-white/60">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-5 py-6 md:flex-row md:items-center md:justify-between">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-[#0A1F33]/60">
            <span className={`${mono} text-[11px] uppercase tracking-wider text-[#0A1F33]/45`}>Web data by Olostep</span>
            {OLOSTEP.map((o) => (
              <span key={o} className={`${mono} rounded-md bg-[#EAF6FE] px-2 py-0.5 text-xs text-[#0B6DB7]`}>{o}</span>
            ))}
          </p>
          <dl className="flex gap-8">
            {[['~120', 'credits per run'], ['2–4 min', 'start to brief'], ['100%', 'claims cited']].map(([v, k]) => (
              <div key={k}>
                <dt className="sr-only">{k}</dt>
                <dd className={`${display} text-xl font-semibold`}>{v}</dd>
                <dd className="text-xs text-[#0A1F33]/50">{k}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* Before / after */}
      <section className="mx-auto max-w-6xl px-5 py-24">
        <Heading eyebrow="Why it exists" title="Six tabs of research, or one run?" sub="The same answer, without the afternoon of copying." />
        <div className="mt-12 grid gap-4 lg:grid-cols-2">
          <Reveal className={`${card} relative overflow-hidden bg-[#FBFDFF] p-6`}>
            <p className={`${mono} flex items-center gap-2 text-xs text-[#B4431F]`}><span className="size-1.5 rounded-full bg-[#E5603A]" />Today</p>
            <div className="relative mt-4 h-[300px]">
              <svg aria-hidden className="absolute inset-0 size-full" preserveAspectRatio="none" viewBox="0 0 100 100">
                <path d="M18 18 L64 12 M64 12 L44 44 M18 18 L44 44 M14 70 L44 44 M44 44 L70 66 M44 90 L70 66" stroke="#E5603A" strokeOpacity=".35" strokeWidth=".4" strokeDasharray="1.5 1.5" fill="none" vectorEffect="non-scaling-stroke" />
              </svg>
              {MESS.map((m, i) => (
                <div key={m.t} className="absolute" style={{ left: m.x, top: m.y }}>
                  <Reveal delay={0.08 * i} y={8}>
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#0B3A5E]/12 bg-white px-2.5 py-1.5 text-[13px] shadow-sm">{m.t}</span>
                    {m.tag && (
                      <span className={`${mono} mt-1 ml-1 flex items-center gap-1 text-[10px] text-[#B4431F]`}><XIcon className="size-3" />{m.tag}</span>
                    )}
                  </Reveal>
                </div>
              ))}
            </div>
          </Reveal>

          <Reveal delay={0.15} className={`${card} p-6 shadow-[0_24px_50px_-28px_rgba(11,58,94,0.35)]`}>
            <p className={`${mono} flex items-center gap-2 text-xs text-[#0B6DB7]`}><span className="size-1.5 rounded-full bg-[#1D9BF0]" />With one run</p>
            <div className="mt-4 rounded-xl border border-[#0B3A5E]/10 bg-[#F8FCFF] p-5">
              <div className="flex items-center justify-between">
                <span className={`${mono} text-[11px] uppercase tracking-wider text-[#0A1F33]/50`}>Cited brief · cal.com</span>
                <span className={`${mono} text-[11px] text-[#0A1F33]/40`}>3 rivals · 14 sources</span>
              </div>
              <p className="mt-4 text-[15px] leading-relaxed">
                Rival B’s customers say support replies take “a few days”<Chip n={5} />, and several are switching to tools with live chat<Chip n={6} />.
              </p>
              <ul className="mt-4 space-y-2 text-sm">
                {['Gap: no same-day support in the segment', 'Idea: same-day support on the team plan', 'First week: shared inbox, 4-hour reply target'].map((t) => (
                  <li key={t} className="flex gap-2"><CheckIcon className="mt-0.5 size-4 shrink-0 text-[#1D9BF0]" />{t}</li>
                ))}
              </ul>
            </div>
          </Reveal>
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="scroll-mt-24 bg-white py-24">
        <div className="mx-auto max-w-6xl px-5">
          <Heading eyebrow="How it works" title="One URL in. Four jobs done for you." sub="Each one is a real call to the web, not a guess." />
          <ol className="relative mt-12 grid gap-4 md:grid-cols-4">
            {STEPS.map((s, i) => (
              <li key={s.title}>
                <Reveal delay={0.12 * i} className={`${card} group relative h-full p-5 transition-colors hover:border-[#1D9BF0]/50`}>
                  <div className="flex items-center justify-between">
                    <span className="grid size-9 place-items-center rounded-[10px] bg-[#EAF6FE] text-[#0B6DB7] transition-transform group-hover:-translate-y-0.5"><s.icon className="size-[18px]" /></span>
                    <span className={`${mono} text-xs text-[#0A1F33]/35`}>0{i + 1}</span>
                  </div>
                  <h3 className={`${display} mt-4 text-lg font-semibold`}>{s.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#0A1F33]/65">{s.text}</p>
                  <p className={`${mono} mt-4 inline-block rounded-md bg-[#F3F9FE] px-2 py-0.5 text-[11px] text-[#0B6DB7] ring-1 ring-[#1D9BF0]/15`}>{s.api}</p>
                  {i < STEPS.length - 1 && <ArrowRightIcon aria-hidden className="absolute top-1/2 -right-3.5 z-10 hidden size-5 -translate-y-1/2 rounded-full bg-white text-[#1D9BF0] md:block" />}
                </Reveal>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* What you get: mini versions of the real brief */}
      <section id="output" className="mx-auto max-w-6xl scroll-mt-24 px-5 py-24">
        <Heading eyebrow="What you get" title="A brief you can act on Monday." sub="Every part of it, shown here in miniature." />
        <div className="mt-12 grid gap-4 md:grid-cols-6">
          {/* Ranked ideas */}
          <Reveal className="rounded-2xl bg-[#0B3A5E] p-6 text-white md:col-span-3">
            <p className={`${mono} text-[11px] uppercase tracking-wider text-[#7CC8F5]`}>Ranked ideas</p>
            <h3 className={`${display} mt-2 text-xl font-semibold`}>The first thing to build is obvious.</h3>
            <ul className="mt-6 space-y-4">
              {IDEAS.map((x, i) => (
                <li key={x.t}>
                  <div className="flex items-baseline justify-between text-sm">
                    <span><span className={`${mono} mr-2 text-white/40`}>{i + 1}</span>{x.t}<Chip n={x.n} /></span>
                    <span className={`${mono} text-xs text-[#7CC8F5]`}>{x.score.toFixed(2)}</span>
                  </div>
                  <span className="mt-1.5 block h-1.5 rounded-full bg-white/10"><Bar value={x.score} delay={0.15 * i} className="bg-[#7CC8F5]" /></span>
                </li>
              ))}
            </ul>
            <p className={`${mono} mt-5 text-[11px] text-white/45`}>score = impact × confidence ÷ effort</p>
          </Reveal>

          {/* Plan */}
          <Reveal delay={0.1} className={`${card} bg-[#F8FCFF] p-6 md:col-span-3`}>
            <p className={label}>Implementation plan</p>
            <h3 className={`${display} mt-2 text-xl font-semibold`}>Phases, blockers, and a first week.</h3>
            <ol className="mt-6 space-y-2.5 text-sm">
              {[
                ['Week 1', 'Shared inbox and a 4-hour reply target', true],
                ['Week 2', 'Live chat on pricing and help pages', true],
                ['Blocker', 'Night cover → rota across two time zones', false],
                ['Metric', 'Median first reply under 4 hours', false],
              ].map(([k, v, done], i) => (
                <Reveal key={k as string} delay={0.2 + 0.1 * i} y={6}>
                  <li className="flex items-center gap-3 rounded-lg border border-[#0B3A5E]/8 bg-white px-3 py-2">
                    <span className={`grid size-4 shrink-0 place-items-center rounded ${done ? 'bg-[#1D9BF0] text-white' : 'ring-1 ring-[#0B3A5E]/20'}`}>{done && <CheckIcon className="size-3" strokeWidth={3} />}</span>
                    <span className={`${mono} w-16 shrink-0 text-[11px] text-[#0A1F33]/45`}>{k}</span>
                    <span>{v}</span>
                  </li>
                </Reveal>
              ))}
            </ol>
          </Reveal>

          {/* Competitor table */}
          <Reveal className={`${card} p-6 md:col-span-2`}>
            <p className={label}>Competitor table</p>
            <table className="mt-4 w-full text-sm">
              <thead><tr className={`${mono} text-left text-[11px] text-[#0A1F33]/45`}><th className="pb-2 font-normal">Rival</th><th className="pb-2 font-normal">Team plan</th><th className="pb-2 font-normal">Chat</th></tr></thead>
              <tbody className="divide-y divide-[#0B3A5E]/8">
                {[['Rival A', '$12/seat', true], ['Rival B', '$15/seat', false], ['Rival C', '$99 flat', true]].map(([r, p, c]) => (
                  <tr key={r as string}><td className="py-2">{r}</td><td className={`${mono} py-2 text-xs`}>{p}</td><td className="py-2">{c ? <CheckIcon className="size-4 text-[#1D9BF0]" /> : <MinusIcon className="size-4 text-[#0A1F33]/30" />}</td></tr>
                ))}
              </tbody>
            </table>
          </Reveal>

          {/* Complaint themes */}
          <Reveal delay={0.1} className={`${card} p-6 md:col-span-2`}>
            <p className={label}>Complaint themes</p>
            <ul className="mt-4 space-y-2.5 text-sm">
              {[['Slow support replies', 5, 11], ['Per-seat price jumps', 2, 7], ['No calendar sync', 8, 4]].map(([t, n, c]) => (
                <li key={t as string} className="flex items-center justify-between gap-2 rounded-lg bg-[#FFF8EE] px-3 py-2 ring-1 ring-[#F2A33A]/25">
                  <span>{t}<Chip n={n as number} /></span>
                  <span className={`${mono} text-[11px] text-[#8A5A0B]`}>{c} posts</span>
                </li>
              ))}
            </ul>
          </Reveal>

          {/* Changes since last run */}
          <Reveal delay={0.2} className={`${card} p-6 md:col-span-2`}>
            <p className={label}>Changes since last run</p>
            <ul className={`${mono} mt-4 space-y-2 text-xs`}>
              <li className="rounded-md bg-[#FDECEC] px-2 py-1.5 text-[#9B2C2C]">− Rival B · team plan $12/seat</li>
              <li className="rounded-md bg-[#E8F7EE] px-2 py-1.5 text-[#1F6B3A]">+ Rival B · team plan $15/seat</li>
              <li className="rounded-md bg-[#E8F7EE] px-2 py-1.5 text-[#1F6B3A]">+ Rival C · launched AI notes</li>
              <li className="rounded-md bg-[#E8F7EE] px-2 py-1.5 text-[#1F6B3A]">+ 6 new complaints</li>
            </ul>
          </Reveal>
        </div>
      </section>

      {/* Sources: the signature */}
      <section id="sources" className="scroll-mt-24 bg-white py-24">
        <div className="mx-auto max-w-6xl px-5">
          <p className={label}>Sources</p>
          <ScrollDarken
            className={`${display} mt-4 max-w-4xl text-3xl leading-[1.15] font-semibold sm:text-[2.75rem]`}
            text="If it has no source, it is not in the report. Every gap, idea and plan cites the pages it came from, and a check step drops anything that does not."
          />
          <Reveal className={`${card} mt-12 max-w-2xl p-6 shadow-sm`}>
            <p className="leading-relaxed">
              Customers of Rival B say replies take “a few days”<Chip n={5} /> and several are switching to tools with live chat<Chip n={6} />.
            </p>
            <p className="mt-2 leading-relaxed text-[#0A1F33]/35 line-through decoration-[#E5603A]/60">
              Most users want a mobile app.
              <span className={`${mono} ml-2 inline-block rounded bg-[#FDECEC] px-1.5 py-0.5 text-[10px] text-[#9B2C2C] no-underline`}>dropped · no source</span>
            </p>
            <ol className={`${mono} mt-5 space-y-1.5 border-t border-[#0B3A5E]/10 pt-4 text-xs text-[#0A1F33]/60`}>
              <li><span className="text-[#0B6DB7]">[5]</span> forum thread · rival-b support complaints</li>
              <li><span className="text-[#0B6DB7]">[6]</span> review page · live chat alternatives</li>
            </ol>
          </Reveal>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="mx-auto max-w-3xl scroll-mt-24 px-5 py-24">
        <Heading eyebrow="FAQ" title="Questions, answered." sub="Short ones." />
        <div className="mt-10 divide-y divide-[#0B3A5E]/10 border-y border-[#0B3A5E]/10">
          {FAQ.map(([q, a]) => (
            <details key={q} className="group py-4">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium [&::-webkit-details-marker]:hidden">
                {q}
                <PlusIcon className="size-4 shrink-0 text-[#1D9BF0] transition-transform group-open:rotate-45" />
              </summary>
              <p className="mt-2 pr-8 text-sm leading-relaxed text-[#0A1F33]/65">{a}</p>
            </details>
          ))}
        </div>
      </section>

      {/* Final call to action */}
      <section className="px-5 pb-20">
        <Reveal className="relative mx-auto max-w-6xl overflow-hidden rounded-3xl bg-gradient-to-br from-[#0B3A5E] via-[#0F4C7A] to-[#1D9BF0] px-6 py-16 text-center text-white sm:px-12">
          <h2 className={`${display} mx-auto max-w-2xl text-3xl font-semibold sm:text-4xl`}>
            See your market through your rivals’ complaints. <span className="text-white/50">It takes one URL.</span>
          </h2>
          <form action="/analyze" method="get" className="mx-auto mt-8 flex w-full max-w-xl flex-col gap-2 sm:flex-row">
            <label htmlFor="cta-url" className="sr-only">Your startup’s website</label>
            <input id="cta-url" name="startup" required placeholder="yourstartup.com" className="h-12 w-full rounded-xl border border-white/20 bg-white px-4 text-base text-[#0A1F33] outline-none focus:ring-4 focus:ring-[#7CC8F5]/50 sm:flex-1" />
            <button type="submit" className="group inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-white px-5 font-medium text-[#0B3A5E] transition hover:bg-[#EAF6FE] focus-visible:ring-4 focus-visible:ring-[#7CC8F5]/50 focus-visible:outline-none">
              Analyze my startup<ArrowRightIcon className="size-4 transition-transform group-hover:translate-x-0.5" />
            </button>
          </form>
        </Reveal>
      </section>

      <footer className="mx-auto flex max-w-6xl flex-wrap justify-between gap-2 px-5 pb-10 text-sm text-[#0A1F33]/55">
        <span>Web data by Olostep (searches, maps, scrapes, Answers, llm_extract).</span>
        <a href="/analyze" className="hover:text-[#0A1F33]">Open the app →</a>
      </footer>
    </>
  );
}
