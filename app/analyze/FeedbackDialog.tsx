'use client';
// Feedback form, opened from the sidebar's Feedback item. Posts to /api/feedback.
import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import type { FeedbackDoc } from '@/lib/db';

type Kind = FeedbackDoc['type'];
const KINDS: [Kind, string][] = [['bug', 'Bug'], ['enhancement', 'Enhancement'], ['feature', 'Feature request'], ['other', 'Other']];
const PLACEHOLDER: Record<Kind, string> = {
  bug: 'What went wrong, and what did you expect?',
  enhancement: 'What could work better?',
  feature: 'What would you like us to add?',
  other: 'What’s on your mind?',
};

export default function FeedbackDialog({ open, onOpenChange }: { open: boolean; onOpenChange(o: boolean): void }) {
  const [type, setType] = useState<Kind>('bug');
  const [message, setMessage] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  useEffect(() => { if (open) setState('idle'); }, [open]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState('sending');
    const r = await fetch('/api/feedback', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type, message, page: location.pathname }),
    }).catch(() => null);
    if (!r?.ok) return setState('error');
    setState('sent');
    setMessage('');
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Send feedback</DialogTitle>
          <DialogDescription>Found a bug or have an idea? Tell us.</DialogDescription>
        </DialogHeader>
        {state === 'sent' ? (
          <p className="text-sm">Thanks, we got it.</p>
        ) : (
          <form onSubmit={submit} className="grid gap-3">
            <div role="radiogroup" aria-label="Feedback type" className="flex flex-wrap gap-2">
              {KINDS.map(([k, label]) => (
                <Button key={k} type="button" role="radio" aria-checked={type === k} size="sm" variant={type === k ? 'default' : 'outline'} onClick={() => setType(k)}>{label}</Button>
              ))}
            </div>
            <Textarea required autoFocus maxLength={5000} rows={5} value={message} onChange={(e) => setMessage(e.target.value)} placeholder={PLACEHOLDER[type]} aria-label="Feedback" />
            {state === 'error' && <p className="text-sm text-destructive">Couldn’t send. Try again.</p>}
            <Button type="submit" disabled={state === 'sending' || !message.trim()}>{state === 'sending' ? 'Sending…' : 'Send'}</Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
