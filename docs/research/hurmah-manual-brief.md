# Hand-made reference strategy brief: Hurmah (hurmah.com)

Researched 2026-12-12 with plain WebSearch and WebFetch only. No Olostep, no app API calls. The goal is to have a reference to compare against the app's `/analyze` output (`lib/strategy.ts`). Read-only evidence from the app's own run traces in `.data/runs/` and `.data/strategy/hurmah.com.json` is cited in Part C.

---

## Part A. How the pipeline researches (file:line)

| Stage | What the code does | Where |
|---|---|---|
| Official site | If the input looks like a URL, it is used as given (`normalizeUrl` keeps only protocol and host). Otherwise it runs `searchWeb("<input> official website", limit 6, no scrape)` and takes the first hit whose host is not on the `NOT_OFFICIAL` blocklist (linkedin, wikipedia, crunchbase, g2, reddit and so on). | strategy.ts:180-195; company.ts:37, 62-67 |
| Own pages | `mapSite(website, 'pricing plans features product about customers', 80)`, then `pickPages(..., ['pricing','product','about'])`. Each key takes the shallowest same-host URL matching `PAGE_PATTERNS`. `product` matches `/product|products|features|platform|solutions/`, so on Hurmah it picked one product page (`/product/brown-abaya-e9d6`), not `/shop`. Home is always read. Each page is clipped to 12k chars, then `tidy()` drops images, link URLs and short nav lines. | strategy.ts:204-218; company.ts:39-44, 77-86, 350-361; olostep.ts:147-155 |
| Profile | Worker LLM prompt: "You profile a **software product** from its own website", with category examples "product analytics", "scheduling software" and pricing as "plans and prices, or 'not public'". The `Profile` type has **no market or country field**. The result goes through `validate(ProfileSchema)`. On a root-level failure `validate` returns `schema.parse({})`: every field empty, and the name falls back to `nameFromHost` ("Hurmah"). | strategy.ts:32, 396-408; schemas.ts:14-22, 75-105 |
| Competitor discovery | (1) If a snapshot exists for the host, **last run's competitors are reused with no new discovery** (`track` defaults to true). (2) Otherwise Olostep Answers gets: `Who are the ${n+2} closest direct competitors of ${name} (${website}), a ${category \|\| 'software product'} for ${audience \|\| 'businesses'}? Only real companies that sell a similar product, each with its official website domain.` with json_format `"Name (domain.com) - reason; ..."`. (3) The reply is parsed by the regex in `parseCompetitorList`. (4) **Fallback when fewer than 2 are parsed:** `searchWeb("${name} alternatives competitors", limit 10)`. Every hit whose URL does not match `/alternative\|vs\|best\|top\|compare\|review/` is accepted, named `nameFromHost(url)`, with the URL cut to the host. The only other filters are: not your own host, not `NOT_OFFICIAL`, and not a duplicate. Nothing checks whether the site sells anything similar. | strategy.ts:240-252, 423-454, 461-476 |
| Competitor research | `mapSite(c.website, 'pricing plans features product', 60)` and `pickPages(['pricing','product'])`, plus a news search `"${name} ${host} launches announces new feature ${YEAR}"`. The worker LLM extracts positioning, features, pricing, launches, strengths and weaknesses using "only the sources given". | strategy.ts:482-519 |
| Complaints | Queries: `"${name} ${category} complaints problems review"` and `"${A OR B OR C} complaints problems switching away"`, restricted to `VOICE_DOMAINS` = reddit, HN, g2, capterra, trustpilot, producthunt. If there are fewer than 2 hits it retries with `" reddit"` and no domain filter. Then it runs one Reddit search per company: `"${name} ${category} reddit complaints problems"`. Quotes must be verbatim (`verifyQuote`) and are attributed to a known name. Themes are a fixed SaaS list: pricing, performance, reliability, support, missing feature, integrations, ease of use, onboarding, privacy & compliance, other. | strategy.ts:28, 536-622; voice.ts:8-31, 89-99 |
| Gaps | `GAP_SYSTEM`: a "product strategy analyst" returns feature_gaps, switching_opportunities, pricing_opportunities and 5-7 ideas scored impact×confidence÷effort. The critic only removes citation ids that do not exist. It never checks whether a competitor or source is relevant. | strategy.ts:632-692 |
| Plans | `PLAN_SYSTEM`: "startup CTO/PM", 3-4 phases, bottlenecks, metrics and first week, for the top `N_PLANS` ideas. | strategy.ts:696-721 |
| Diff | `prices()` only recognises `$ € £`. PKR "Rs." prices are never compared. | strategy.ts:754-756 |

---

## Part B. Manual brief

### 1. Profile

- **What it is:** Hurmah Modest is a small, direct-to-consumer **modest-fashion e-commerce store in Pakistan** selling abayas. Its copy also mentions robes, coats and hijabs, but only an "Abaya" category is live. Tagline: "Modesty, beautifully drawn." The name is Arabic حرمة, which the site translates as "dignity and honour". The brand began on Instagram (@hurmah_modest). [hurmah.com](https://hurmah.com), [/about](https://hurmah.com/about)
- **Category:** Modest fashion / abaya DTC e-commerce. It is **not software.**
- **Audience:** Women in Pakistan who want everyday and occasion modest wear.
- **Market:** Pakistan only. Delivery nationwide, prices in PKR, WhatsApp number on +92.
- **Pricing:** 17 abaya styles. Sale prices run about Rs 2,640-6,000 (list prices Rs 3,300-7,500). A "12.12 Sale" gives flat 20% off. Free delivery over Rs 10,000. 8 of the 17 styles are sold out. [/shop](https://hurmah.com/shop)
- **Key features:** Cash on delivery, nationwide delivery, nida, chiffon and jersey fabrics "chosen for Pakistani weather", 7-day size exchange (homepage), accounts and order tracking (`/track`), support via Instagram and WhatsApp.
- **Weak spots seen on the site:** the product page has a "Size guide" heading with **no chart**, and sizes appear as a bare length number ("56"). There is an "Exchanges" heading with no policy text, no reviews and about 3 photos per product. There is no size, colour or price filter. The about page has no returns policy. [product page](https://hurmah.com/product/brown-abaya-e9d6)

### 2. Competitors (direct: Pakistani online abaya and modest-wear brands with COD)

| Competitor | Site | Why it's direct |
|---|---|---|
| Black Camels | [blackcamels.com.pk](https://blackcamels.com.pk/) | Pakistani modest-fashion brand founded in 2016. It designs in-house, sells abayas and hijabs online with COD, and is in the 6k+ price band. It is the closest in style and channel. |
| Al-Deebaj | [aldeebaj.com](https://aldeebaj.com/) | Pakistani modest-wear retailer with 247 abayas, COD nationwide and physical stores. It is the volume player on price (it has "under 4000/5000" abaya collections). |
| Abaya.pk | [abaya.pk](https://abaya.pk/) | Pure-play Pakistani abaya and hijab store with abayas at about Rs 3-5k on sale. This is the same price band as Hurmah. |
| The Hijab Company | [thehijabcompany.pk](https://thehijabcompany.pk/collections/modest-shrugs) | Pakistani hijab, abaya and shrug store with 7k+ Trustindex reviews and a strong hijab-first funnel. |
| (Indirect) Sapphire Modest Wear, LAAM marketplace | [sapphire-online.com](https://sapphire-online.com/collections/modest-wear?page=1), laam.pk | Mainstream apparel brands and marketplaces that take share in the same search queries. |

Source for the landscape list (follower counts and price bands): [blogpakistan.pk roundup](https://blogpakistan.pk/best-abaya-brands-in-pakistan/).

### 3. Competitor intel

**Black Camels:** Positioning is in-house-designed modest fashion with "100,000+ orders" and a 4.86★ rating from 940 reviews. Adult abayas cost Rs 6,489-11,439. It also sells kids' abayas, Umrah and prayer wear, co-ords, hijabs, niqabs and activewear. *Strengths:* size charts on product pages, **custom size, colour and length via WhatsApp**, international delivery, cards plus COD, a reviews page and a broad catalogue. *Weaknesses:* expensive for the mass market, no returns on custom, discounted or altered items, and only a 48-hour window to report defects. [source](https://blackcamels.com.pk/)

**Al-Deebaj:** A family modest-wear retailer for men, women and kids, with stores in Lahore, Karachi, Rawalpindi and elsewhere. Featured abayas cost Rs 7,600-9,800 (20% off on sale), and it has budget collections under Rs 4k and 5k. *Strengths:* 15-day exchange and refund, COD and cards, 4.74★ from 1,213 reviews, an offline presence and a wide range (247 abayas). *Weaknesses:* a generalist identity, with no size guide visible on the home page. [source](https://aldeebaj.com/)

**Abaya.pk:** Presents itself as the "Leading Brand for Abaya & Hijab Online Shopping". Abayas cost about Rs 3,080-4,990 on sale, hijabs about Rs 480-600. *Strengths:* hijab and accessory depth for basket building, and a reviews badge of 4.8 from about 2,100 reviews. *Weaknesses:* **no returns or exchanges on sale items**, a higher free-delivery threshold (Rs 12k), and review counts that don't match each other (1,739 vs 2,107). [source](https://abaya.pk/)

**The Hijab Company:** A hijab-led modest store with a wide colour and cut palette for abayas, plus shrugs and inners. *Strengths:* social proof (Trustindex 4.7 from about 7,000 reviews). *Weaknesses:* reviewers note sizing runs small ("Medium size for slim girls is best") and occasional QC defects. [Trustindex](https://www.trustindex.io/reviews/www.thehijabcompany.pk)

### 4. Customer complaints in this market

Hurmah itself has **no public reviews anywhere** (no hits on search, Trustpilot or Reddit). These are market-level pains:

1. **"Looks nothing like the picture": colour, fabric and stitching.** Trustpilot reviews of modest-wear stores, for example [Modasty](https://ca.trustpilot.com/review/modasty.com), [Mariam's Collection](https://uk.trustpilot.com/review/mariam-col.com?page=2) and [Aapas](https://uk.trustpilot.com/review/aapasonline.com?page=4).
2. **Fit and length.** Abaya length is the most common fit problem, and size conventions differ from store to store. See [The Hijab Company blog](https://blog.thehijabcompany.pk/?p=2361), [souqannisa size guide](https://souqannisa.com/blogs/news/how-to-find-your-perfect-abaya-size-online-abaya-size-guide) and the THC Trustindex sizing comments ([link](https://www.trustindex.io/reviews/www.thehijabcompany.pk)).
3. **Refunds and returns refused or partial, plus slow support.** For example [LAAM on Trustpilot](https://www.trustpilot.com/review/laam.pk?page=5) and [Anaqa Inspired](https://ca.trustpilot.com/review/anaqainspired.com). Abaya.pk excludes sale items from returns entirely ([abaya.pk](https://abaya.pk/)).
4. **Delivery delays and poor tracking with COD.** For example [Khudabaksh](https://uk.trustpilot.com/review/khudabaksh.com) (a 14-day COD delivery quote) and LAAM courier complaints.
5. **The seller's side of COD:** about 1 in 5 COD parcels in Pakistan returns undelivered (RTO). Some categories are reported at 30-40%+. Merchant guides for fashion say to show real photos from several angles and **state measurements, not just sizes**. Sources: [DHL PK](https://www.dhl.com/discover/en-pk/e-commerce-advice/e-commerce-best-practice/subscription-marketing/how-pakistani-e-commerce-sellers-can-reduce-cod-returns), [Markaz](https://www.markaz.app/blog-post/cod-return-rates-in-pakistan-how-to-reduce-them), [trade.gov](https://www.trade.gov/knowledge-product/pakistan-ecommerce).
6. Distrust of small modest brands in general: a Reddit thread the app itself found, [r/muslimgirlswithtaste](https://www.reddit.com/r/muslimgirlswithtaste/comments/1vvzeps/my_problem_with_current_modest_fashion_brands/), and the [Annah Hariri fraud exposé on r/Hijabis](https://reddit.com/r/Hijabis/comments/rw17cv/annah_hariri_expos%C3%A9_thousands_of_customers_accuse). These were not fetched (reddit blocked WebFetch), so only their titles are confirmed.

### 5. Gaps and ranked ideas

**Gaps vs competitors:** no real size or length chart (Black Camels has one, plus custom length). The exchange policy is not written down (Al-Deebaj states 15 days and refunds). There are no reviews or social proof (all four competitors show 4.7-4.9★ with 900-7,000 reviews). The catalogue is thin: 17 styles, half sold out, against 247 at Al-Deebaj and no hijab or accessory add-ons like Abaya.pk. There is no custom-length option. Delivery is domestic only.

| # | Idea | Impact | Effort | Conf. | Evidence |
|---|---|---|---|---|---|
| 1 | **Make fit certain:** a real length chart (height to abaya length, e.g. 5'2" → 52-54"), body measurements per style, a "your height" picker on the product page, and a written "free size exchange in 7 days, sale items included" policy. | 5 | 2 | 5 | Empty size guide on the [product page](https://hurmah.com/product/brown-abaya-e9d6); fit pain ([THC blog](https://blog.thehijabcompany.pk/?p=2361), [Trustindex](https://www.trustindex.io/reviews/www.thehijabcompany.pk)); COD RTO guidance ([Markaz](https://www.markaz.app/blog-post/cod-return-rates-in-pakistan-how-to-reduce-them)); abaya.pk refuses sale returns ([abaya.pk](https://abaya.pk/)) |
| 2 | **Custom length on WhatsApp, made to order**, as a no-return premium option (matches Black Camels at Hurmah's lower price). | 4 | 2 | 4 | [Black Camels](https://blackcamels.com.pk/); length complaints above |
| 3 | **Collect and show reviews with real-customer photos and videos** (a post-delivery WhatsApp request, displayed on product pages) to counter "not like the picture" distrust. | 4 | 2 | 4 | Competitor ratings ([Black Camels](https://blackcamels.com.pk/), [Al-Deebaj](https://aldeebaj.com/), [abaya.pk](https://abaya.pk/)); mismatch complaints ([Modasty](https://ca.trustpilot.com/review/modasty.com), [Mariam's](https://uk.trustpilot.com/review/mariam-col.com?page=2)) |
| 4 | **Cut COD refusals:** WhatsApp order confirmation before dispatch, plus a small prepaid discount or partial advance for orders over Rs 10k. | 4 | 2 | 3 | [DHL PK](https://www.dhl.com/discover/en-pk/e-commerce-advice/e-commerce-best-practice/subscription-marketing/how-pakistani-e-commerce-sellers-can-reduce-cod-returns), [trade.gov](https://www.trade.gov/knowledge-product/pakistan-ecommerce) |
| 5 | **Hijab and inner add-ons** to reach the Rs 10k free-delivery threshold, and restock the 8 sold-out styles before adding new ones. | 3 | 3 | 3 | [/shop](https://hurmah.com/shop); [abaya.pk](https://abaya.pk/) hijab depth |

### 6. Implementation plan: Idea 1 "Make fit certain"

- **Goal:** cut size-related exchanges and COD refusals by 30%, and raise product-page conversion, within 6 weeks.
- **Week 1 (measure):** measure every live style laid flat (length, chest, sleeve, hem width) and write a height-to-length table, using the existing "56"-style length labels. Log the current exchange and refusal reasons from WhatsApp and Instagram DMs as a baseline.
- **Week 2 (build):** fill the empty "Size guide" and "Exchanges" sections on every product page. Add a "Your height" selector that suggests a length. Publish a returns and exchange page linked from the footer and checkout, covering sale items.
- **Week 3 (launch):** add one model photo per style that states her height and the size worn. Send the size suggestion in the WhatsApp order-confirmation message.
- **Weeks 4-6 (iterate):** track exchange rate by style and correct the chart where a style runs long or short.
- **Bottlenecks and fixes:** inconsistent sizing between production batches → measure each batch and print the measurement on the packing slip. Exchange abuse → limit to one free exchange with tags intact. Small-team bandwidth → a WhatsApp Business quick-reply template for size questions.
- **Metrics:** size-exchange rate, COD RTO rate, product-page conversion, and number of size questions in DMs.

---

## Part C. Where the app goes wrong for Hurmah (predicted and confirmed from traces)

### Why it returned thecompanycheck.com and mirror.co.uk (confirmed chain)

1. **First run `strategy-2026-12-12T13-31-56-164Z-a9u5`: the profile failed.** Groq JSON mode returned `json_validate_failed`. The plain-mode retry (strategy.ts:858-861) produced output that failed `ProfileSchema` at the root (trace: `schema profile ok:false issues:1 repaired:false`). `validate` then returns `schema.parse({})` (schemas.ts:104-105). The profile ended up as `{name:"Hurmah", category:"", audience:""}` (checkpoint `stages.profile`). The run carried on with no warning, because the profile event only flags `!!me.one_liner` (strategy.ts:233).
2. **Discovery then asked about a software company.** With an empty category and audience, the Answers task becomes "…closest direct competitors of Hurmah (https://hurmah.com), a **software product** for **businesses**?" (strategy.ts:438). Hurmah has no web footprint, so Answers returned nothing parseable. Its only source was hurmah.com itself.
3. **The fallback search accepted any domain.** `searchWeb("Hurmah alternatives competitors")` (strategy.ts:449) matches pages that simply contain the word "Hurmah": a company-registry listing on thecompanycheck.com and a mirror.co.uk article. The URL filter (strategy.ts:450) only rejects listicle-like paths. `NOT_OFFICIAL` (company.ts:37) has no news sites or company-data aggregators, and no relevance check exists. `normalizeUrl` strips the path, so the article becomes `https://www.mirror.co.uk`. `nameFromHost` turns `mirror.co.uk` into **"Mirror.co"** (company.ts:69-73), because it drops only the last label and so mishandles `.co.uk` and `.com.pk`.
4. **Bad competitors are saved and reused.** The snapshot `.data/strategy/hurmah.com.json` stored them. Later runs (`…14-15-56…qlfc`, `…14-19-58…k2lo`) got a **correct** profile ("Hurmah Modest", "modest fashion e-commerce") but skipped discovery. `prev.competitors` is reused whenever a snapshot exists (strategy.ts:240, 246-247, `track` default true at 125). The k2lo checkpoint shows `discover.sources: []` and there is no discover step in its cost. **The wrong competitors persist until the snapshot file is deleted.**
5. Downstream, the research stage dutifully extracted "pricing" for thecompanycheck (B2B data plans) and Mirror+ (£1 subscriptions). The news query (strategy.ts:494) found their launches. The critic (strategy.ts:674-692) kept everything because the citations were valid ids. Complaint stats were `proposed 0 / verified 0`, and the run still reported "16 complaints" from the degraded Olostep-only path (strategy.ts:625), which turns thread titles into complaints with no quotes.

### Stage-by-stage risk for a non-SaaS, local-market business

| Stage | Would the logic get Hurmah right? | Why / where |
|---|---|---|
| Site | Yes. A URL was given, so no `find_website` call. A name-only input "Hurmah" would likely resolve to hurmaproject.com or the Ukrainian HR company Hurma (a manual search shows those). | strategy.ts:181-186 |
| Pages | Partly. It read home, about and one product page; `/shop` (the real catalogue) does not match `PAGE_PATTERNS`. The map query is SaaS-worded ("pricing plans features"). | strategy.ts:207-208; company.ts:39-44 |
| Profile | Fragile. The prompt says "software product". On any root-level schema failure everything is silently blanked. There is no country or market field, so "Pakistan" is lost downstream. Even the good run invented a "Convenient size guide" and a "Built-in return policy" that the site does not actually provide (the headings are empty). | strategy.ts:403-407; schemas.ts:104-105; strategy.ts:32 |
| Discovery | No, for this business. The defaults are "software product for businesses". There is no country in the task, so it would return global modest brands (Modanisa, Haute Hijab) even with a good profile. The fallback accepts any domain, and there is no "is this a store selling similar products" check. | strategy.ts:438, 447-451 |
| Competitor research | Weak for Shopify-style stores. `pricing` never matches. `product` picks one random `/products/<item>`. The news query "launches announces new feature" is SaaS phrasing. | strategy.ts:487-494 |
| Complaints | Poor. `VOICE_DOMAINS` is SaaS-centric (G2, Capterra, HN, Product Hunt). "switching away" is SaaS phrasing. Hurmah has zero reviews. Themes lack fit/sizing, delivery/courier, fabric/quality-vs-photo and returns/refunds, so real fashion complaints map to "other" or "reliability". Pakistani discussion happens on Instagram, Facebook and Google reviews, none of which are searched. | strategy.ts:28, 537-540, 556; voice.ts:8-24 |
| Gaps / ideas | Content can still be reasonable (the k2lo ideas "Make fit expectations concrete" and "Show fabric movement" match this brief), but they come from the profile, not the competitor or complaint evidence. The critic cannot detect irrelevant competitors. | strategy.ts:632-640, 674-692 |
| Plans | k2lo produced 0 plans (quality.plans 0). | strategy.ts:705-720 |
| Diff | PKR prices are never diffed. | strategy.ts:755 |

### Most likely fixes (not applied; repo is read-only for this task)
- Treat an empty profile (no category or one_liner) as a hard error or retry, not a silent default. Remove the `'software product' / 'businesses'` fallbacks (strategy.ts:438).
- Do not persist or reuse a snapshot whose competitors came from the fallback, and invalidate it when the profile category changes (strategy.ts:246, 348).
- In the fallback, require a relevance check: one Answers or LLM yes/no ("does <domain> sell <category>?"), or at least block news and data aggregators. Fix `nameFromHost` for multi-part TLDs.
- Add `market`/`country` to the profile and pass it into the discovery and complaint queries. Make the profile, map and complaint prompts category-neutral, and extend the themes (fit, delivery, quality-vs-listing, returns).
