'use client';
// Settings: the user's profile and their integrations (Notion).
import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { connectNotion, NOTION_ENABLED } from './notion-client';

export type User = { email: string; name?: string; picture?: string };
type Status = { configured: boolean; connected: boolean; workspace: string | null };

export const initials = (u: User) => (u.name ?? u.email).split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((s) => s[0]!.toUpperCase()).join('');

const MESSAGES = { cancelled: 'Notion connection was cancelled.', failed: 'Notion didn’t confirm the connection. Try again.', blocked: 'Allow pop-ups for this site to connect Notion.' };

export default function SettingsDialog({ user, open, onOpenChange, tab = 'profile' }: { user: User; open: boolean; onOpenChange(o: boolean): void; tab?: string }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = () => fetch('/api/notion').then((r) => (r.ok ? r.json() : null)).then(setStatus).catch(() => setStatus(null));
  useEffect(() => { if (open && NOTION_ENABLED) { setError(null); load(); } }, [open]);

  async function connect() {
    setBusy(true); setError(null);
    const r = await connectNotion();
    if (r !== 'connected') setError(MESSAGES[r]);
    await load();
    setBusy(false);
  }
  async function disconnect() {
    setBusy(true);
    await fetch('/api/notion', { method: 'DELETE' });
    await load();
    setBusy(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>{NOTION_ENABLED ? 'Your account and connected apps.' : 'Your account.'}</DialogDescription>
        </DialogHeader>
        <Tabs defaultValue={NOTION_ENABLED ? tab : 'profile'}>
          <TabsList>
            <TabsTrigger value="profile">Profile</TabsTrigger>
            {NOTION_ENABLED && <TabsTrigger value="integrations">Integrations</TabsTrigger>}
          </TabsList>

          <TabsContent value="profile" className="pt-4">
            <div className="flex items-center gap-4">
              <Avatar className="size-12">
                {user.picture && <AvatarImage src={user.picture} alt="" referrerPolicy="no-referrer" />}
                <AvatarFallback>{initials(user)}</AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <p className="truncate font-semibold">{user.name ?? user.email}</p>
                <p className="truncate text-muted-foreground">{user.email}</p>
              </div>
            </div>
            <p className="mt-4 text-xs text-muted-foreground">Your name and picture come from your Google account.</p>
          </TabsContent>

          {NOTION_ENABLED && <TabsContent value="integrations" className="pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4">
              <div className="min-w-0">
                <p className="font-semibold">Notion</p>
                <p className="text-muted-foreground">
                  {!status ? 'Checking…'
                    : status.connected ? <>Connected{status.workspace && <> to <b className="text-foreground">{status.workspace}</b></>}. Use “Send to Notion” on any report.</>
                    : 'Send your briefs and reports to your Notion workspace as private pages.'}
                </p>
              </div>
              {status && !status.configured ? (
                <span className="text-xs text-muted-foreground">Not set up on this server</span>
              ) : status?.connected ? (
                <Button variant="outline" onClick={disconnect} disabled={busy}>Disconnect</Button>
              ) : (
                <Button onClick={connect} disabled={busy || !status}>{busy ? 'Connecting…' : 'Connect Notion'}</Button>
              )}
            </div>
            {error && <p role="alert" className="mt-3 text-destructive">{error}</p>}
          </TabsContent>}
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
