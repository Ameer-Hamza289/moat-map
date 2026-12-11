import './globals.css';
import type { ReactNode } from 'react';
import { APP_NAME, APP_TAGLINE } from '@/lib/config';

export const metadata = { title: APP_NAME, description: APP_TAGLINE };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
