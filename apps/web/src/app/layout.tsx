import type { Metadata, Viewport } from 'next';
import './globals.css';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
  themeColor: '#000000',
};

export const metadata: Metadata = {
  title: '88CUT · โยนคลิป แล้วส่งงานได้เลย',
  description: 'ตัดคลิปสั้นสไตล์ CAMT ให้อัตโนมัติ พร้อมซับไทย บนมือถือและคอม ไฟล์ไม่ออกจากเครื่อง',
  appleWebApp: { capable: true, statusBarStyle: 'black-translucent', title: '88CUT' },
};

/** Runs before the first paint, so a light-theme user never sees a dark flash. */
const themeScript = `try{if(localStorage.getItem('88cut_theme')==='light'){var c=document.documentElement.classList;c.remove('dark');c.add('light');document.querySelector('meta[name="theme-color"]')?.setAttribute('content','#F2F2F7')}}catch(e){}`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="th" className="dark" suppressHydrationWarning>
      <head>
        {['Regular', 'Bold'].map((w) => (
          <link
            key={w}
            rel="preload"
            href={`/fonts/line-seed-sans-th/LINESeedSansTH-${w}.woff2`}
            as="font"
            type="font/woff2"
            crossOrigin="anonymous"
          />
        ))}
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="overscroll-none bg-canvas font-sans text-ink-primary antialiased selection:bg-accent-blue/30">
        {children}
      </body>
    </html>
  );
}
