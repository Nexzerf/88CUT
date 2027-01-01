import type { Metadata, Viewport } from 'next';
import './globals.css';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  themeColor: '#09090B',
};

export const metadata: Metadata = {
  title: '88CUT — Apple-Grade AI Auto-Editor Studio',
  description:
    'Zero-cost web & mobile AI video auto-editing studio with OpenThai2.1 (#1 VISAI Thai ASR), AI Background Removal, Transitions, Stickers, SFX & BGM.',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: '88CUT',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="th" className="dark">
      <body className="font-sans bg-canvas text-ink-primary antialiased selection:bg-accent-blue/30 selection:text-ink-primary overscroll-none">
        {children}
      </body>
    </html>
  );
}
