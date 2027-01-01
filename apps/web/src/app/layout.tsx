import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: '88CUT — Apple-Grade AI Auto-Editor Studio',
  description:
    'Zero-cost web AI video auto-editing studio with OpenThai2.1 (#1 VISAI Thai ASR), AI Background Removal, Transitions, Stickers, SFX & BGM.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="th" className="dark">
      <body className="font-sans bg-canvas text-ink-primary antialiased selection:bg-accent-blue/30 selection:text-ink-primary">
        {children}
      </body>
    </html>
  );
}
