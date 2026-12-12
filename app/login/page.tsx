import { redirect } from 'next/navigation';
import { getSession, safeNext } from '@/lib/auth';
import AuthCard from './AuthCard';

export const dynamic = 'force-dynamic';

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
  const target = safeNext(next);
  const session = await getSession();
  if (session) redirect(session.admin ? '/admin' : target);
  return <AuthCard mode="login" next={target} error={error} />;
}
