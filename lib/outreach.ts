// Personalized outreach email, grounded only in the cited company report.
import { getLLM, parseJsonObject, providerLabel } from './llm';
import { olo, parseJsonContent, CREDITS, MOCK } from './olostep';

export type Sender = { name?: string; company?: string; offer?: string; goal?: string; tone?: string };
export type OutreachEmail = { subject: string; body: string; writer: string; credits: number };

const SYSTEM = `You write short, specific B2B cold emails.
Rules:
- Use ONLY facts from the company report you are given. Never invent numbers, names, customers or news.
- Open with one concrete, recent detail about the prospect (a product launch, news item, pricing change, hiring, or a stated goal) and say why it made you write.
- Connect that detail to what the sender offers in one or two sentences. No generic flattery.
- One clear, low-friction call to action.
- 90 to 140 words in the body. Plain text, no markdown, no placeholders like [Name] unless the recipient name is unknown, then greet the team.
- Subject line under 8 words, specific to the prospect.
Return JSON: {"subject": string, "body": string}.`;

function brief(company: string, report: string, s: Sender): string {
  return `Prospect: ${company}

Sender:
- Name: ${s.name || '(not given; sign off with a first name placeholder-free closing)'}
- Company: ${s.company || '(not given)'}
- What they offer: ${s.offer || '(not given; keep the offer generic but relevant to the prospect)'}
- Goal of the email: ${s.goal || 'book a 15-minute intro call'}
- Tone: ${s.tone || 'friendly, direct'}

Company report (cited research):
${report.slice(0, 12000)}`;
}

export async function writeOutreach(company: string, report: string, sender: Sender): Promise<OutreachEmail> {
  const llm = getLLM();
  if (llm) {
    const res = await llm.chat({ system: SYSTEM, messages: [{ role: 'user', content: brief(company, report, sender) }], json: true, maxTokens: 4000 });
    const j = parseJsonObject(res.text);
    if (!j?.body) throw new Error(`${providerLabel(llm.provider)} did not return an email.`);
    return { subject: String(j.subject ?? '').trim(), body: String(j.body).trim(), writer: `${providerLabel(llm.provider)} (${llm.model})`, credits: 0 };
  }

  // Olostep-only: Answers drafts the email from the report (20 credits).
  if (MOCK) return { subject: `Idea for ${company}`, body: `Mock email for ${company}.`, writer: 'Olostep Answers (mock)', credits: 0 };
  const task = `${SYSTEM.replace(/Return JSON:.*$/s, '')}\nWrite the email now. Do not search for other companies.\n\n${brief(company, report.slice(0, 3000), sender)}`;
  const r = await olo<any>('/answers', { task, json_format: { subject: '', body: '' } }, { cache: false });
  const j = parseJsonContent(r?.result?.json_content) as any;
  const body = typeof j === 'string' ? j : j?.body;
  if (!body || body === 'NOT_FOUND') throw new Error('Olostep Answers did not return an email.');
  return { subject: String(j?.subject ?? `Idea for ${company}`).trim(), body: String(body).trim(), writer: 'Olostep Answers', credits: CREDITS.answer };
}
