import type { Metadata } from 'next';
import { IBM_Plex_Sans_Thai } from 'next/font/google';
import './globals.css';

const ibmPlexSansThai = IBM_Plex_Sans_Thai({
  subsets: ['thai', 'latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-ibm-plex-sans-thai',
  display: 'swap',
});

export const metadata: Metadata = {
  title: '88CUT — Personal AI Auto-Editor & Batch Studio',
  description: 'Zero-cost local-first personal AI video auto-editing studio and hands-free batch pipeline.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="th" className={`${ibmPlexSansThai.variable} dark`}>
      <body className="font-sans bg-canvas text-ink-primary antialiased selection:bg-accent-blue/30 selection:text-ink-primary">
        {children}
      </body>
    </html>
  );
}
