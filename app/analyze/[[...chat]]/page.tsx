import { notFound } from 'next/navigation';
import { getLLM } from '@/lib/llm';
import { getSession } from '@/lib/auth';
import { chats } from '@/lib/db';
import ResearchApp from '../../ResearchApp';
import type { Turn } from '../chat';

export const dynamic = 'force-dynamic'; // read LLM_PROVIDER / keys at request time

// /analyze starts a new chat; /analyze/<id> reopens a saved one.
export default async function Page({ params, searchParams }: { params: Promise<{ chat?: string[] }>; searchParams: Promise<{ startup?: string; mode?: string }> }) {
  const [{ chat }, { startup, mode }, session] = await Promise.all([params, searchParams, getSession()]);
  if (chat && chat.length > 1) notFound();
  const id = chat?.[0];
  const saved = id ? await (await chats()).findOne({ _id: id, email: session!.email }) : null;
  if (id && !saved) notFound();
  const llm = getLLM(); // only whether one is set: provider and model names stay off the page
  return (
    <main className="mx-auto max-w-[1120px] px-5 pt-2 pb-16">
      <ResearchApp
        key={id ?? 'new'} // another chat is a fresh page, never the previous chat's state
        hasLlm={!!llm} chatId={id} initialTurns={(saved?.turns as Turn[] | undefined) ?? []}
        initialStartup={id ? undefined : startup} initialMode={mode === 'one' ? 'one' : 'strategy'}
      />
      <footer className="mt-10 font-[family-name:var(--font-mono)] text-xs text-[#0A1F33]/55">
        Every claim links to its source.
      </footer>
    </main>
  );
}
