// Public privacy policy (linked from the Google sign-in consent screen).
import type { Metadata } from 'next';
import { APP_NAME } from '@/lib/config';

export const metadata: Metadata = { title: `Privacy policy · ${APP_NAME}` };

export default function Privacy() {
  return (
    <main className="min-h-dvh bg-[#F5FAFE] px-5 py-16 text-[#0A1F33]">
      <article className="mx-auto max-w-2xl space-y-5 text-sm leading-relaxed [&_h2]:mt-8 [&_h2]:text-lg [&_h2]:font-semibold [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">
        <h1 className="text-3xl font-semibold tracking-tight">Privacy policy</h1>
        <p className="text-[#0A1F33]/60">Last updated 12 December 2026</p>
        <p>This policy explains what {APP_NAME} collects when you use it, why, and what you can do about it.</p>

        <h2>What we collect</h2>
        <ul>
          <li><b>Your Google account basics:</b> your email address, name and profile picture, which Google shares when you choose &ldquo;Continue with Google&rdquo;. We don&apos;t get your password or access to your Gmail, Drive or anything else.</li>
          <li><b>What you ask the app:</b> the startup URLs, company names and questions you enter, and the reports the app produces, saved as your chats.</li>
          <li><b>Feedback you send</b> through the in-app Feedback button.</li>
          <li><b>Usage counts:</b> how many research credits you use per day, so we can apply fair-use limits.</li>
        </ul>

        <h2>How we use it</h2>
        <ul>
          <li>To sign you in and keep your chats available to you.</li>
          <li>To run the research you ask for. Your inputs are sent to our web-research and AI model providers only to produce your answer.</li>
          <li>To prevent abuse, fix problems and improve the app.</li>
        </ul>
        <p>We don&apos;t sell your data or use it for advertising.</p>

        <h2>Where it&apos;s stored</h2>
        <p>Your data is stored in our database (MongoDB Atlas). Sign-in uses a secure, signed cookie that lasts up to 7 days. Technical traces of research runs are deleted automatically after 30 days.</p>

        <h2>Your choices</h2>
        <ul>
          <li>You can delete any chat from the app.</li>
          <li>To have all your data deleted, send a request through the in-app Feedback button and we&apos;ll remove it.</li>
          <li>You can revoke the app&apos;s access at any time from your Google account&apos;s security settings.</li>
        </ul>

        <h2>Changes</h2>
        <p>If this policy changes, we&apos;ll update the date above.</p>

        <p className="pt-6"><a href="/" className="text-[#0B5CAD] hover:underline">← Back home</a></p>
      </article>
    </main>
  );
}
