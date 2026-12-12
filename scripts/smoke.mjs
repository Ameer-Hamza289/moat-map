// First thing at kickoff: `npm run smoke` checks both API keys with 2 tiny calls (~1 Olostep credit).
const OLO = process.env.OLOSTEP_API_KEY;
const ANT = process.env.ANTHROPIC_API_KEY;
let ok = true;

if (!OLO) { console.error('✗ OLOSTEP_API_KEY missing (.env.local)'); ok = false; }
else {
  const r = await fetch('https://api.olostep.com/v1/scrapes', {
    method: 'POST',
    headers: { Authorization: `Bearer ${OLO}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ url_to_scrape: 'https://example.com', formats: ['markdown'] }),
  });
  const j = await r.json().catch(() => ({}));
  if (r.ok) console.log('✓ Olostep scrape works:', (j?.result?.markdown_content ?? '').slice(0, 60).replace(/\n/g, ' '), '…');
  else { console.error('✗ Olostep', r.status, JSON.stringify(j).slice(0, 300)); ok = false; }
  const c = await fetch('https://api.olostep.com/v1/user/credits/info', { headers: { Authorization: `Bearer ${OLO}` } });
  if (c.ok) console.log('  Olostep credits:', JSON.stringify(await c.json()));
}

const GROQ = process.env.GROQ_API_KEY;
if (GROQ) {
  const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${GROQ}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: process.env.LLM_MODEL ?? 'openai/gpt-oss-120b', max_tokens: 64, messages: [{ role: 'user', content: 'Say OK' }] }),
  });
  const j = await r.json().catch(() => ({}));
  if (r.ok) console.log('✓ Groq works:', j.model);
  else { console.error('✗ Groq', r.status, JSON.stringify(j).slice(0, 300)); ok = false; }
}

if (!ANT || ANT.includes('...') || !ANT.startsWith('sk-ant-')) console.log(GROQ ? '· ANTHROPIC_API_KEY not set (fine: Groq is the writer)' : '· No LLM key: the app runs Olostep-only');
else {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': ANT, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: process.env.ANTHROPIC_MODEL ?? 'claude-opus-5-5', max_tokens: 64, output_config: { effort: 'low' }, messages: [{ role: 'user', content: 'Say OK' }] }),
  });
  const j = await r.json().catch(() => ({}));
  if (r.ok) console.log('✓ Claude works:', j.model);
  else { console.error('✗ Claude', r.status, JSON.stringify(j).slice(0, 300)); ok = false; }
}
process.exit(ok ? 0 : 1);
