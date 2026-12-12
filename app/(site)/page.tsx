import { ArrowRightIcon, CheckIcon, FileTextIcon, LineChartIcon, RadarIcon, SearchIcon, TargetIcon } from 'lucide-react';
import { APP_NAME } from '@/lib/config';

const display = 'font-[family-name:var(--font-display)] tracking-tight';
const mono = 'font-[family-name:var(--font-mono)]';

/** The signature: every claim in the product carries a numbered source chip. */
function Chip({ n }: { n: number }) {
  return (
    <sup
      className={`${mono} mx-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded bg-[#1D9BF0]/12 px-1 text-[10px] font-medium text-[#0B6DB7] ring-1 ring-[#1D9BF0]/30 transition-colors hover:bg-[#1D9BF0] hover:text-white`}
    >
      {n}
    </sup>
  );
}

function StartForm({ id }: { id: string }) {
  return (
    <form action="/analyze" method="get" className="flex w-full max-w-xl flex-col gap-2 sm:flex-row">
      <label htmlFor={id} className="sr-only">Your startup’s website</label>
      <input
        id={id}
        name="startup"
        placeholder="yourstartup.com"
        className="h-12 w-full rounded-xl sm:flex-1 border border-[#0B3A5E]/15 bg-white px-4 text-base shadow-sm outline-none transition focus:border-[#1D9BF0] focus:ring-4 focus:ring-[#1D9BF0]/20"
      />
      <button
        type="submit"
        className="group inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[#0B3A5E] px-5 font-medium text-white shadow-sm transition hover:bg-[#0A2F4D] focus-visible:ring-4 focus-visible:ring-[#1D9BF0]/40 focus-visible:outline-none"
      >
        Analyze my startup
        <ArrowRightIcon className="size-4 transition-transform group-hover:translate-x-0.5" />
      </button>
    </form>
  );
}

const STEPS = [
  { icon: FileTextIcon, title: 'Reads your site', text: 'Maps your pages and profiles what you sell, who it is for and what it costs.' },
  { icon: RadarIcon, title: 'Finds your rivals', text: 'Picks the closest competitors on its own and reads their pricing, product pages and launch news.' },
  { icon: SearchIcon, title: 'Mines complaints', text: 'Searches forums and review sites for what customers dislike about them, and about you.' },
  { icon: TargetIcon, title: 'Ranks what to build', text: 'Scores each idea by impact, confidence and effort, then plans the top three.' },
];

export default function LandingDraft() {
  return (
    <>
      {/* Nav */}
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <a href="/" className={`${display} flex items-center gap-2 text-lg font-semibold`}>
          <span className="relative grid size-7 place-items-center rounded-lg bg-[#0B3A5E]">
            <span className="absolute inset-x-1.5 top-[55%] h-px bg-[#BFE3FA]" />
            <span className="size-2 -translate-y-1 rounded-full bg-[#7CC8F5]" />
          </span>
          {APP_NAME}
        </a>
        <nav className="hidden items-center gap-7 text-sm text-[#0A1F33]/70 md:flex">
          <a href="#how" className="hover:text-[#0A1F33]">How it works</a>
          <a href="#output" className="hover:text-[#0A1F33]">What you get</a>
          <a href="#sources" className="hover:text-[#0A1F33]">Sources</a>
        </nav>
        <a href="/analyze" className="rounded-lg border border-[#0B3A5E]/20 bg-white px-4 py-2 text-sm font-medium transition hover:border-[#1D9BF0] hover:text-[#0B6DB7]">Open the app</a>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden">
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-0 h-[560px] bg-gradient-to-b from-[#BFE3FA] via-[#DDF0FC] to-[#F3F9FE]" />
        <div aria-hidden className="pointer-events-none absolute -top-24 right-[-10%] size-[520px] rounded-full bg-[#7CC8F5]/40 blur-3xl" />
        <div className="relative mx-auto grid max-w-6xl gap-12 px-5 pt-10 pb-20 lg:grid-cols-[1.05fr_1fr] lg:items-center lg:pt-16">
          <div className="motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4 motion-safe:duration-700">
            <p className={`${mono} mb-4 inline-flex items-center gap-2 rounded-full bg-white/70 px-3 py-1 text-xs text-[#0B3A5E] ring-1 ring-[#0B3A5E]/10`}>
              <span className="size-1.5 rounded-full bg-[#1D9BF0]" /> Competitor research, with receipts
            </p>
            <h1 className={`${display} text-5xl leading-[1.02] font-semibold sm:text-6xl lg:text-[4.25rem]`}>
              Find where your rivals’ customers are <span className="text-[#1D9BF0]">unhappy</span>. Build that.
            </h1>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-[#0A1F33]/70">
              Paste your website. The agent finds your competitors, reads what their customers complain about, and hands back a cited plan for what to build next.
            </p>
            <div className="mt-8"><StartForm id="hero-url" /></div>
            <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-1 text-sm text-[#0A1F33]/60">
              {['2–4 minutes per run', 'Every claim links to its source', 'No signup'].map((t) => (
                <li key={t} className="flex items-center gap-1.5"><CheckIcon className="size-4 text-[#1D9BF0]" />{t}</li>
              ))}
            </ul>
          </div>

          {/* Report preview */}
          <div className="relative motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-6 motion-safe:duration-1000">
            <div aria-hidden className="absolute -inset-3 -z-10 rounded-[28px] bg-white/40 blur-xl" />
            <div className="overflow-hidden rounded-2xl border border-[#0B3A5E]/10 bg-white shadow-[0_30px_60px_-20px_rgba(11,58,94,0.35)]">
              <div className="flex items-center justify-between border-b border-[#0B3A5E]/10 bg-[#F3F9FE] px-4 py-2.5">
                <span className={`${mono} text-xs text-[#0A1F33]/60`}>strategy-brief · example</span>
                <span className="rounded-full bg-[#F2A33A]/15 px-2 py-0.5 text-[11px] font-medium text-[#8A5A0B]">Illustrative data</span>
              </div>
              <div className="space-y-5 p-5 text-sm">
                <div>
                  <p className={`${mono} mb-2 text-[11px] tracking-wide text-[#0A1F33]/50 uppercase`}>What customers complain about</p>
                  <ul className="space-y-2">
                    <li className="flex gap-2.5"><span className="mt-1.5 size-2 shrink-0 rounded-full bg-[#F2A33A]" /><span><b>Rival A:</b> price jumps sharply at the team tier<Chip n={3} /></span></li>
                    <li className="flex gap-2.5"><span className="mt-1.5 size-2 shrink-0 rounded-full bg-[#F2A33A]" /><span><b>Rival B:</b> support replies take days<Chip n={5} /><Chip n={6} /></span></li>
                    <li className="flex gap-2.5"><span className="mt-1.5 size-2 shrink-0 rounded-full bg-[#F2A33A]" /><span><b>Rival C:</b> missing calendar integration<Chip n={8} /></span></li>
                  </ul>
                </div>
                <div>
                  <p className={`${mono} mb-2 text-[11px] tracking-wide text-[#0A1F33]/50 uppercase`}>Ranked ideas</p>
                  <ul className="space-y-2.5">
                    {[
                      ['Flat-price team plan', 92],
                      ['Same-day support promise', 74],
                      ['Calendar integration', 51],
                    ].map(([t, s]) => (
                      <li key={t as string}>
                        <div className="flex justify-between"><span>{t}</span><span className={`${mono} text-xs text-[#0A1F33]/50`}>score {Number(s) / 10}</span></div>
                        <div className="mt-1 h-1.5 rounded-full bg-[#BFE3FA]/60"><div className="h-full rounded-full bg-[#1D9BF0]" style={{ width: `${s}%` }} /></div>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* How it works: a real sequence */}
      <section id="how" className="mx-auto max-w-6xl scroll-mt-8 px-5 py-20">
        <h2 className={`${display} max-w-2xl text-3xl font-semibold sm:text-4xl`}>One URL in. Four jobs done for you.</h2>
        <ol className="mt-10 grid gap-4 md:grid-cols-4">
          {STEPS.map((s, i) => (
            <li key={s.title} className="relative rounded-2xl border border-[#0B3A5E]/10 bg-white p-5">
              <span className={`${mono} text-xs text-[#1D9BF0]`}>Step {i + 1}</span>
              <s.icon className="mt-3 size-6 text-[#0B3A5E]" />
              <h3 className={`${display} mt-3 text-lg font-semibold`}>{s.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-[#0A1F33]/65">{s.text}</p>
              {i < STEPS.length - 1 && <ArrowRightIcon aria-hidden className="absolute top-1/2 -right-3.5 hidden size-5 -translate-y-1/2 rounded-full bg-[#F3F9FE] text-[#1D9BF0] md:block" />}
            </li>
          ))}
        </ol>
      </section>

      {/* What you get */}
      <section id="output" className="bg-white py-20">
        <div className="mx-auto max-w-6xl px-5">
          <h2 className={`${display} max-w-2xl text-3xl font-semibold sm:text-4xl`}>A brief you can act on Monday.</h2>
          <div className="mt-10 grid gap-4 md:grid-cols-6">
            <div className="rounded-2xl bg-[#0B3A5E] p-6 text-white md:col-span-3">
              <LineChartIcon className="size-6 text-[#7CC8F5]" />
              <h3 className={`${display} mt-4 text-xl font-semibold`}>Ranked ideas, not a pile of notes</h3>
              <p className="mt-2 text-sm leading-relaxed text-white/75">Each idea is scored by impact × confidence ÷ effort, with the evidence behind it, so the first thing to build is obvious.</p>
            </div>
            <div className="rounded-2xl border border-[#0B3A5E]/10 bg-[#F3F9FE] p-6 md:col-span-3">
              <FileTextIcon className="size-6 text-[#1D9BF0]" />
              <h3 className={`${display} mt-4 text-xl font-semibold`}>Plans with bottlenecks and fixes</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#0A1F33]/65">The top three ideas come with phases, the blockers you will hit, how to solve each, success metrics and a first week.</p>
            </div>
            {[
              ['Competitor table', 'Positioning, pricing and recent launches side by side.'],
              ['Complaint themes', 'What customers say, grouped by company, each with a link.'],
              ['Changes since last run', 'Re-run later to see new launches, price moves and new complaints.'],
            ].map(([t, d]) => (
              <div key={t} className="rounded-2xl border border-[#0B3A5E]/10 bg-white p-6 md:col-span-2">
                <h3 className={`${display} text-lg font-semibold`}>{t}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-[#0A1F33]/65">{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Sources: the signature */}
      <section id="sources" className="mx-auto grid max-w-6xl gap-10 px-5 py-20 lg:grid-cols-2 lg:items-center">
        <div>
          <h2 className={`${display} text-3xl font-semibold sm:text-4xl`}>If it has no source, it is not in the report.</h2>
          <p className="mt-4 max-w-lg leading-relaxed text-[#0A1F33]/70">
            Every gap, opportunity and idea cites the pages it came from. A check step drops anything without a valid citation, and the full source list sits at the bottom of every brief.
          </p>
        </div>
        <div className="rounded-2xl border border-[#0B3A5E]/10 bg-white p-6 shadow-sm">
          <p className="leading-relaxed">
            Customers of Rival B say replies take “a few days”<Chip n={5} /> and several are switching to tools with live chat<Chip n={6} />.
          </p>
          <ol className={`${mono} mt-5 space-y-1.5 border-t border-[#0B3A5E]/10 pt-4 text-xs text-[#0A1F33]/60`}>
            <li><span className="text-[#0B6DB7]">[5]</span> forum thread · rival-b support complaints</li>
            <li><span className="text-[#0B6DB7]">[6]</span> review page · live chat alternatives</li>
          </ol>
        </div>
      </section>

      {/* CTA */}
      <section className="px-5 pb-20">
        <div className="relative mx-auto max-w-6xl overflow-hidden rounded-3xl bg-gradient-to-br from-[#0B3A5E] via-[#0F4C7A] to-[#1D9BF0] px-6 py-14 text-center text-white sm:px-12">
          <div aria-hidden className="absolute inset-x-0 bottom-0 h-px bg-[#BFE3FA]/40" />
          <h2 className={`${display} mx-auto max-w-2xl text-3xl font-semibold sm:text-4xl`}>See your market through your rivals’ complaints.</h2>
          <div className="mt-8 flex justify-center"><StartForm id="cta-url" /></div>
        </div>
      </section>

      <footer className="mx-auto max-w-6xl px-5 pb-10 text-sm text-[#0A1F33]/55">
        Web data by Olostep (searches, maps, scrapes, Answers, llm_extract).
      </footer>
    </>
  );
}
