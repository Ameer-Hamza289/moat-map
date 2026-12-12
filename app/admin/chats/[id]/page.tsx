import Link from 'next/link';
import { notFound } from 'next/navigation';
import { fmt, secs } from '@/lib/admin';
import { chats } from '@/lib/db';
import { deleteChat } from '../../actions';
import { ConfirmButton } from '../../client';
import { Badge, PageHeader, Panel, btnDanger, link } from '../../ui';

type Turn = { id?: string; kind?: string; text?: string; b?: string; credits?: number; elapsedMs?: number; error?: string | null; stopped?: boolean; startedAt?: number; final?: any };

/** The readable answer of a turn, whatever kind it was. */
const answerOf = (t: Turn): string => String(t.final?.text ?? t.final?.strategy?.analysis?.summary ?? t.final?.report ?? '').trim();

export default async function ChatPage({ params }: { params: Promise<{ id: string }> }) {
  const id = decodeURIComponent((await params).id);
  const chat = await (await chats()).findOne({ _id: id });
  if (!chat) notFound();
  const turns = (chat.turns ?? []) as Turn[];

  return (
    <>
      <p className="text-sm"><Link href="/admin/chats" className={link}>← Chats</Link></p>
      <PageHeader title={chat.title || 'Untitled'} sub={<>By <Link className={link} href={`/admin/users/${encodeURIComponent(chat.email)}`}>{chat.email}</Link> · created {fmt(chat.createdAt)} · updated {fmt(chat.updatedAt)}</>}>
        <form action={deleteChat}>
          <input type="hidden" name="id" value={chat._id} /><input type="hidden" name="back" value="/admin/chats" />
          <ConfirmButton message="Delete this chat? This can't be undone." className={btnDanger}>Delete chat</ConfirmButton>
        </form>
      </PageHeader>
      {turns.length === 0 && <Panel><p className="text-sm text-[#0A1F33]/60">This chat has no turns.</p></Panel>}
      {turns.map((t, i) => {
        const answer = answerOf(t);
        return (
          <Panel key={t.id ?? i} title={`Turn ${i + 1}`} note={`${t.credits ?? 0} credits · ${secs(t.elapsedMs)}${t.startedAt ? ` · ${fmt(t.startedAt)}` : ''}`}
            action={<div className="flex gap-1.5"><Badge tone="blue">{t.kind ?? 'turn'}</Badge>{t.error ? <Badge tone="red">error</Badge> : t.stopped ? <Badge tone="amber">stopped</Badge> : null}</div>}>
            <p className="text-sm font-medium">{t.text}{t.b ? ` vs ${t.b}` : ''}</p>
            {t.error && <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{t.error}</p>}
            {answer && <p className="mt-3 max-h-64 overflow-y-auto whitespace-pre-wrap rounded-lg bg-[#0A1F33]/[0.03] p-3 text-sm text-[#0A1F33]/80">{answer.slice(0, 4000)}{answer.length > 4000 ? '…' : ''}</p>}
          </Panel>
        );
      })}
    </>
  );
}
