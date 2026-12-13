'use client';
// The app's left sidebar: logo and New analysis on top, saved chats in the middle, Feedback and the user's menu at the bottom.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChevronsUpDownIcon, LogOutIcon, MessageSquareIcon, MessageSquareTextIcon, PlusIcon, SettingsIcon } from 'lucide-react';
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader,
  SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarRail,
} from '@/components/ui/sidebar';
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import type { ChatSummary } from '@/lib/db';
import FeedbackDialog from './FeedbackDialog';
import SettingsDialog, { initials, type User } from './SettingsDialog';

/** Tells apart chats with the same title: the date, or the time when another one is from the same day. Null if the title is unique. */
export function dupLabel(c: ChatSummary, all: ChatSummary[]): string | null {
  const twins = all.filter((d) => d !== c && d.title === c.title);
  if (!twins.length) return null;
  const d = new Date(c.updatedAt);
  return twins.some((t) => new Date(t.updatedAt).toDateString() === d.toDateString())
    ? d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export default function AppSidebar({ appName, user, chats: initial }: { appName: string; user: User; chats: ChatSummary[] }) {
  const path = usePathname();
  const [settings, setSettings] = useState(false);
  const [feedback, setFeedback] = useState(false);
  const [chats, setChats] = useState(initial);
  const [local, setLocal] = useState(false); // times are formatted in the browser's zone, after hydration (the server's is UTC)
  useEffect(() => setLocal(true), []);
  const [usage, setUsage] = useState<{ left: number; limit: number } | null>(null);
  useEffect(() => setChats(initial), [initial]);
  // A chat was saved (ResearchApp): reload the list and the credits left, without re-rendering the page under it.
  useEffect(() => {
    const loadUsage = () => fetch('/api/usage').then((r) => (r.ok ? r.json() : null)).then((u) => u && setUsage(u)).catch(() => {});
    const reload = () => {
      fetch('/api/chats').then((r) => (r.ok ? r.json() : null)).then((l) => Array.isArray(l) && setChats(l)).catch(() => {});
      loadUsage();
    };
    loadUsage();
    addEventListener('chats-changed', reload);
    return () => removeEventListener('chats-changed', reload);
  }, []);

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" render={<Link href="/analyze" />} tooltip={appName}>
              <img src="/logo-mark.png" alt="" className="size-8 shrink-0" />
              <span className="truncate font-semibold">{appName}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton render={<Link href="/analyze" />} isActive={path === '/analyze'} tooltip="New analysis">
              <PlusIcon /><span>New analysis</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup className="group-data-[collapsible=icon]:hidden">
          <SidebarGroupLabel>Chats</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {chats.length === 0 && <p className="px-2 py-1.5 text-xs text-sidebar-foreground/60">Your analyses will show up here.</p>}
              {chats.map((c) => {
                // Two chats with the same name (the same business run twice): the date tells them apart, kept out of the truncation.
                const when = local ? dupLabel(c, chats) : null;
                return (
                <SidebarMenuItem key={c.id}>
                  <SidebarMenuButton render={<Link href={`/analyze/${c.id}`} />} isActive={path === `/analyze/${c.id}`} title={when ? `${c.title} · ${new Date(c.updatedAt).toLocaleString()}` : c.title}>
                    <MessageSquareIcon /><span className="truncate">{c.title}</span>{when && <span className="ml-auto shrink-0 text-xs text-sidebar-foreground/50">{when}</span>}
                  </SidebarMenuButton>
                </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        {usage && (
          <p className="px-2 text-xs text-sidebar-foreground/60 group-data-[collapsible=icon]:hidden" title="Resets at midnight UTC. A full analysis uses about 120.">
            <span className="font-medium text-sidebar-foreground">{usage.left}</span> of {usage.limit} credits left today
          </p>
        )}
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton onClick={() => setFeedback(true)} tooltip="Feedback">
              <MessageSquareTextIcon /><span>Feedback</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger render={<SidebarMenuButton size="lg" className="data-popup-open:bg-sidebar-accent" />}>
                <Avatar className="size-8 rounded-lg">
                  {user.picture && <AvatarImage src={user.picture} alt="" referrerPolicy="no-referrer" />}
                  <AvatarFallback className="rounded-lg">{initials(user)}</AvatarFallback>
                </Avatar>
                <span className="grid min-w-0 flex-1 text-left text-sm leading-tight">
                  <span className="truncate font-medium">{user.name ?? user.email}</span>
                  <span className="truncate text-xs text-sidebar-foreground/60">{user.email}</span>
                </span>
                <ChevronsUpDownIcon className="ml-auto size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="start" className="min-w-56">
                <DropdownMenuGroup>
                  <DropdownMenuLabel className="truncate">{user.email}</DropdownMenuLabel>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => setSettings(true)}><SettingsIcon />Settings</DropdownMenuItem>
                <DropdownMenuItem onClick={() => (document.getElementById('logout-form') as HTMLFormElement | null)?.requestSubmit()}>
                  <LogOutIcon />Log out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <form id="logout-form" action="/api/auth/logout" method="post" hidden />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
      <SettingsDialog user={user} open={settings} onOpenChange={setSettings} />
      <FeedbackDialog open={feedback} onOpenChange={setFeedback} />
    </Sidebar>
  );
}
