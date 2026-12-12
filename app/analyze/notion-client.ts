'use client';
// Open Notion's consent screen in a popup and wait for the callback page to report back.
export function connectNotion(): Promise<'connected' | 'cancelled' | 'failed' | 'blocked'> {
  const w = window.open('/api/notion/connect', 'notion', 'width=520,height=720');
  if (!w) return Promise.resolve('blocked');
  return new Promise((resolve) => {
    const done = (s: 'connected' | 'cancelled' | 'failed') => { removeEventListener('message', onMsg); clearInterval(iv); resolve(s); };
    const onMsg = (e: MessageEvent) => { if (e.origin === location.origin && e.data?.notion) done(e.data.notion); };
    const iv = setInterval(() => { if (w.closed) setTimeout(() => done('cancelled'), 300); }, 500); // closed without finishing
    addEventListener('message', onMsg);
  });
}
