import React from 'react';

/**
 * Injects @font-face rules directly inside the Remotion composition so both
 * browser <Player> preview and headless @remotion/renderer MP4 exports render
 * official CMU Font and LINE Seed Sans TH identically offline.
 */
export const BundledFonts: React.FC<{ baseUrl?: string }> = ({ baseUrl = '' }) => {
  const prefix = baseUrl.replace(/\/+$/, '');
  const css = `
    @font-face {
      font-family: 'CMU';
      src: url('${prefix}/fonts/cmu/CMU-Light.woff2') format('woff2');
      font-weight: 300;
      font-style: normal;
    }
    @font-face {
      font-family: 'CMU';
      src: url('${prefix}/fonts/cmu/CMU-Regular.woff2') format('woff2');
      font-weight: 400;
      font-style: normal;
    }
    @font-face {
      font-family: 'CMU';
      src: url('${prefix}/fonts/cmu/CMU-Bold.woff2') format('woff2');
      font-weight: 700;
      font-style: normal;
    }
    @font-face {
      font-family: 'LINE Seed Sans TH';
      src: url('${prefix}/fonts/line-seed-sans-th/LINESeedSansTH-Regular.woff2') format('woff2');
      font-weight: 400;
      font-style: normal;
    }
    @font-face {
      font-family: 'LINE Seed Sans TH';
      src: url('${prefix}/fonts/line-seed-sans-th/LINESeedSansTH-Bold.woff2') format('woff2');
      font-weight: 700;
      font-style: normal;
    }
    @font-face {
      font-family: 'LINE Seed Sans TH';
      src: url('${prefix}/fonts/line-seed-sans-th/LINESeedSansTH-ExtraBold.woff2') format('woff2');
      font-weight: 800;
      font-style: normal;
    }
    @font-face {
      font-family: 'LINE Seed Sans TH';
      src: url('${prefix}/fonts/line-seed-sans-th/LINESeedSansTH-Black.woff2') format('woff2');
      font-weight: 900;
      font-style: normal;
    }
  `;

  return <style dangerouslySetInnerHTML={{ __html: css }} />;
};
