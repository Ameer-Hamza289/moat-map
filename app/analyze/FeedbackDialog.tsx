'use client';
// Feedback form, opened from the sidebar's Feedback item: optional 1-5 star rating plus a message. Posts to /api/feedback.
import { useEffect, useState } from 'react';
import { Star } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import type { FeedbackDoc } from '@/lib/db';
import { RATING_MAX } from '@/lib/ratings';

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
  const [rating, setRating] = useState(0); // 0 = not rated
  const [hover, setHover] = useState(0);
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  useEffect(() => { if (open) setState('idle'); }, [open]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState('sending');
    const r = await fetch('/api/feedback', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type, message, ...(rating && { rating }), page: location.pathname }),
    }).catch(() => null);
    if (!r?.ok) return setState('error');
    setState('sent');
    setMessage('');
    setRating(0);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Send feedback</DialogTitle>
          <DialogDescription>Rate us, report a bug or share an idea.</DialogDescription>
        </DialogHeader>
        {state === 'sent' ? (
          <p className="text-sm">Thanks, we got it.</p>
        ) : (
          <form onSubmit={submit} className="grid gap-3">
            <div className="flex items-center gap-2">
              <div role="radiogroup" aria-label={`Rating out of ${RATING_MAX}`} className="flex" onMouseLeave={() => setHover(0)}>
                {Array.from({ length: RATING_MAX }, (_, i) => i + 1).map((n) => (
                  <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? 's' : ''}`}
                    onClick={() => setRating(rating === n ? 0 : n)} onMouseEnter={() => setHover(n)}
                    className="rounded p-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <Star className={`size-6 ${n <= (hover || rating) ? 'fill-amber-400 text-amber-400' : 'text-muted-foreground'}`} />
                  </button>
                ))}
              </div>
              <span className="text-xs text-muted-foreground">{rating ? `${rating} of ${RATING_MAX}` : 'Rate us (optional)'}</span>
            </div>
            <div role="radiogroup" aria-label="Feedback type" className="flex flex-wrap gap-2">
              {KINDS.map(([k, label]) => (
                <Button key={k} type="button" role="radio" aria-checked={type === k} size="sm" variant={type === k ? 'default' : 'outline'} onClick={() => setType(k)}>{label}</Button>
              ))}
            </div>
            <Textarea autoFocus maxLength={5000} rows={5} value={message} onChange={(e) => setMessage(e.target.value)} placeholder={PLACEHOLDER[type]} aria-label="Feedback" />
            {state === 'error' && <p className="text-sm text-destructive">Couldn’t send. Try again.</p>}
            <Button type="submit" disabled={state === 'sending' || (!message.trim() && !rating)}>{state === 'sending' ? 'Sending…' : 'Send'}</Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
