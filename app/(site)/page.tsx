import { ArrowRightIcon, CheckIcon, MinusIcon, PlusIcon } from 'lucide-react';
import { APP_NAME } from '@/lib/config';
import Hero from './Hero';
import Nav from './Nav';
import { Reveal, ScrollDarken } from './motion';
import { BeforeAfter, CtaGlow, RankedIdeas, RunLog, SourcesDemo, Stagger } from './sections';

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

const PAGE_CSS = `
@keyframes ba-jitter{0%,100%{transform:translate(0,0) rotate(0)}25%{transform:translate(1.5px,-1px) rotate(-.6deg)}75%{transform:translate(-1px,1.5px) rotate(.5deg)}}
.ba-jitter{display:inline-flex;animation:ba-jitter 3.2s ease-in-out infinite}
:root{interpolate-size:allow-keywords}
#faq details::details-content{block-size:0;overflow:hidden;transition:block-size .3s cubic-bezier(.22,1,.36,1),content-visibility .3s allow-discrete}
#faq details[open]::details-content{block-size:auto}
@media (prefers-reduced-motion: reduce){.ba-jitter{animation:none}#faq details::details-content{transition:none}}`;

const STEPS = ['Market gaps', 'Customer needs', 'Ranked opportunities', 'Action plan'];




const FAQ = [
  ['How does it work?', 'MoatMap reads your website (or works from your description if you do not have one), maps your closest competitors, and studies what customers say in forums and reviews. From that evidence it identifies market gaps and unmet needs, ranks growth opportunities by impact, confidence and effort, and turns the top ones into an action plan. Every recommendation links to its source.'],
  ['What do I get at the end?', 'A growth brief with the gaps in your market, ranked opportunities, and an action plan for the top three: first-week tasks, likely blockers with fixes, and the metrics that show it is working. It also includes a competitor overview and a full source list. Run it again later to see what changed in your market.'],
  ['Is it only for software companies?', 'No. It works equally well for online stores and local service businesses. It looks for competitors selling to the same customers, within the same country when you sell locally, and excludes news sites, directories and marketplaces.'],
  ['How much does a run cost?', 'A full strategy run uses about 120 credits and is capped at 250, so costs never run away. Credits measure the web requests a run makes, such as page reads and searches, and the running total is shown live.'],
  ['Do I need an account?', 'Yes. You sign in before your first run so usage is tracked against your account. Browsing this page needs no account.'],
  ['What data does it use?', 'Public pages only: your website, your competitors’ websites, and public forum and review pages. It never logs in anywhere and never reads private data.'],
  ['Is anything stored?', 'The most recent run for each site is kept on the server so the next run can highlight what changed: new launches, pricing moves and new complaints.'],
  ['How long does it take?', 'Typically two to four minutes. You can follow each step live and stop at any time. If a step fails, Try again resumes from where it stopped rather than starting over.'],
] as const;

const FOOTER = [
  ['Product', [['#how', 'How it works'], ['#output', 'What you get'], ['#sources', 'Sources'], ['#faq', 'FAQ']]],
  ['App', [['/analyze', 'Analyze a business'], ['/login', 'Sign in']]],
  ['Legal', [['/privacy', 'Privacy']]],
] as const;

export default function Landing() {
  return (
    <>
      <style>{PAGE_CSS}</style>
      <Nav name={APP_NAME} />
      <Hero />

      {/* Proof strip: what powers it, and the honest numbers */}
      <section aria-label="What powers a run" className="border-y border-[#0B3A5E]/8 bg-white/60">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-5 py-6 md:flex-row md:items-center md:justify-between">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-[#0A1F33]/60">
            <span className={`${mono} text-[11px] uppercase tracking-wider text-[#0A1F33]/45`}>From research to action</span>
            {STEPS.map((o) => (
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
        <Heading eyebrow="The problem" title="Most growth decisions are made on guesswork." sub="MoatMap replaces hunches with evidence from your real market." />
        <BeforeAfter />
      </section>

      {/* How it works */}
      <section id="how" className="scroll-mt-24 bg-white py-24">
        <div className="mx-auto max-w-6xl px-5">
          <Heading eyebrow="How it works" title="Built on real market evidence, not assumptions." sub="Here is a sample run, step by step." />
          <RunLog />
        </div>
      </section>

      {/* What you get: mini versions of the real brief */}
      <section id="output" className="mx-auto max-w-6xl scroll-mt-24 px-5 py-24">
        <Heading eyebrow="What you get" title="A growth plan you can start this week." sub="Gaps, opportunities, actions and market changes, previewed below." />
        <div className="mt-12 grid gap-4 md:grid-cols-6">
          {/* Ranked ideas */}
          <Reveal className="rounded-2xl bg-[#0B3A5E] p-6 text-white md:col-span-3">
            <p className={`${mono} text-[11px] uppercase tracking-wider text-[#7CC8F5]`}>Ranked opportunities</p>
            <h3 className={`${display} mt-2 text-xl font-semibold`}>Know exactly what to prioritize first.</h3>
            <RankedIdeas />
          </Reveal>

          {/* Plan */}
          <Reveal delay={0.1} className={`${card} bg-[#F8FCFF] p-6 md:col-span-3`}>
            <p className={label}>Action plan</p>
            <h3 className={`${display} mt-2 text-xl font-semibold`}>Week-by-week actions, blockers and success metrics.</h3>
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
              <thead><tr className={`${mono} text-left text-[11px] text-[#0A1F33]/45`}><th className="pb-2 font-normal">Competitor</th><th className="pb-2 font-normal">Team plan</th><th className="pb-2 font-normal">Chat</th></tr></thead>
              <tbody className="divide-y divide-[#0B3A5E]/8">
                {[['Competitor A', '$12/seat', true], ['Competitor B', '$15/seat', false], ['Competitor C', '$99 flat', true]].map(([r, p, c]) => (
                  <tr key={r as string}><td className="py-2">{r}</td><td className={`${mono} py-2 text-xs`}>{p}</td><td className="py-2">{c ? <CheckIcon className="size-4 text-[#1D9BF0]" /> : <MinusIcon className="size-4 text-[#0A1F33]/30" />}</td></tr>
                ))}
              </tbody>
            </table>
          </Reveal>

          {/* Complaint themes */}
          <Reveal delay={0.1} className={`${card} p-6 md:col-span-2`}>
            <p className={label}>Unmet customer needs</p>
            <Stagger className="mt-4 space-y-2.5 text-sm">
              {[['Slow support replies', 5, 11], ['Per-seat price jumps', 2, 7], ['No calendar sync', 8, 4]].map(([t, n, c]) => (
                <div key={t as string} className="flex items-center justify-between gap-2 rounded-lg bg-[#FFF8EE] px-3 py-2 ring-1 ring-[#F2A33A]/25">
                  <span>{t}<Chip n={n as number} /></span>
                  <span className={`${mono} text-[11px] text-[#8A5A0B]`}>{c} posts</span>
                </div>
              ))}
            </Stagger>
          </Reveal>

          {/* Changes since last run */}
          <Reveal delay={0.2} className={`${card} p-6 md:col-span-2`}>
            <p className={label}>Market changes since last run</p>
            <Stagger className={`${mono} mt-4 space-y-2 text-xs`} gap={0.18}>
              {[
                <div key="a" className="rounded-md bg-[#FDECEC] px-2 py-1.5 text-[#9B2C2C] line-through decoration-[#9B2C2C]/40">− Competitor B · team plan $12/seat</div>,
                <div key="b" className="rounded-md bg-[#E8F7EE] px-2 py-1.5 text-[#1F6B3A]">+ Competitor B · team plan $15/seat</div>,
                <div key="c" className="rounded-md bg-[#E8F7EE] px-2 py-1.5 text-[#1F6B3A]">+ Competitor C · launched AI notes</div>,
                <div key="d" className="rounded-md bg-[#E8F7EE] px-2 py-1.5 text-[#1F6B3A]">+ 6 new complaints</div>,
              ]}
            </Stagger>
          </Reveal>
        </div>
      </section>

      {/* Sources: the signature */}
      <section id="sources" className="scroll-mt-24 bg-white py-24">
        <div className="mx-auto max-w-6xl px-5">
          <p className={label}>Sources</p>
          <ScrollDarken
            className={`${display} mt-4 max-w-4xl text-3xl leading-[1.15] font-semibold sm:text-[2.75rem]`}
            text="Recommendations you can trust. Every gap, opportunity and action links to the pages it came from, and a verification step removes anything that cannot be traced."
          />
          <SourcesDemo />
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="mx-auto max-w-3xl scroll-mt-24 px-5 py-24">
        <Heading eyebrow="FAQ" title="Common questions," sub="answered plainly." />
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
            Find your next growth move. <span className="text-white/50">Start with a URL or a single sentence.</span>
          </h2>
          <div className="mx-auto mt-8 w-full max-w-xl">
            <CtaGlow>
          <form action="/analyze" method="get" className="flex w-full flex-col gap-2 sm:flex-row">
            <label htmlFor="cta-url" className="sr-only">Your website, or a description of your business</label>
            <input id="cta-url" name="startup" required maxLength={500} placeholder="yourbusiness.com, or describe what you sell" className="h-12 w-full rounded-xl border border-white/20 bg-white px-4 text-base text-[#0A1F33] outline-none focus:ring-4 focus:ring-[#7CC8F5]/50 sm:flex-1" />
            <button type="submit" className="group inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-white px-5 font-medium text-[#0B3A5E] transition hover:bg-[#EAF6FE] focus-visible:ring-4 focus-visible:ring-[#7CC8F5]/50 focus-visible:outline-none">
              Analyze my business<ArrowRightIcon className="size-4 transition-transform group-hover:translate-x-0.5" />
            </button>
          </form>
            </CtaGlow>
          </div>
        </Reveal>
      </section>

      <footer className="border-t border-[#0B3A5E]/10">
        <div className="mx-auto grid max-w-6xl grid-cols-2 gap-x-6 gap-y-10 px-5 py-14 sm:grid-cols-3 md:grid-cols-[1.6fr_1fr_1fr_1fr]">
          <Reveal y={10} className="col-span-2 sm:col-span-3 md:col-span-1">
            <a href="/" aria-label={APP_NAME} className="inline-block"><img src="/logo.png" alt="" className="h-8 w-auto" /></a>
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-[#0A1F33]/60">
              Evidence-based growth plans: find the gaps in your market and the actions that close them.<a href="#sources" aria-label="How sources work"><Chip n={1} /></a>
            </p>
          </Reveal>
          {FOOTER.map(([title, links], i) => (
            <Reveal key={title} delay={0.06 * (i + 1)} y={10}>
              <p className={`${mono} text-[11px] uppercase tracking-wider text-[#0A1F33]/45`}>{title}</p>
              <ul className="mt-4 space-y-2.5 text-sm">
                {links.map(([href, text]) => (
                  <li key={href}>
                    <a href={href} className="group inline-flex items-center gap-1 text-[#0A1F33]/70 transition-colors hover:text-[#0A1F33] focus-visible:rounded focus-visible:ring-2 focus-visible:ring-[#1D9BF0] focus-visible:outline-none">
                      {text}<ArrowRightIcon aria-hidden className="size-3 -translate-x-1 opacity-0 transition group-hover:translate-x-0 group-hover:opacity-100" />
                    </a>
                  </li>
                ))}
              </ul>
            </Reveal>
          ))}
        </div>
        <div className={`${mono} mx-auto flex max-w-6xl flex-wrap justify-between gap-2 border-t border-[#0B3A5E]/8 px-5 py-6 text-[11px] text-[#0A1F33]/45`}>
          <span>© {new Date().getFullYear()} {APP_NAME}</span>
          <span>Every claim links to the page it came from.</span>
        </div>
      </footer>
    </>
  );
}
