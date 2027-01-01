'use client';

import type { AssetItem } from '@/types/timeline';

const loadedFonts = new Set<string>();

/**
 * Dynamically registers uploaded Vault fonts (.ttf, .otf, .woff, .woff2)
 * into document.fonts so both the Studio UI and Remotion Player can render them immediately.
 */
export async function ensureVaultFontsLoaded(assets: Array<AssetItem & { url?: string }>): Promise<void> {
  if (typeof window === 'undefined' || typeof FontFace === 'undefined') return;

  const fontAssets = assets.filter((a) => a.type === 'font');
  for (const asset of fontAssets) {
    if (loadedFonts.has(asset.id)) continue;
    const url = asset.url || `/api/media/${asset.filePath.split('/').map(encodeURIComponent).join('/')}`;
    try {
      const face = new FontFace(asset.name, `url(${url})`);
      const loaded = await face.load();
      document.fonts.add(loaded);
      loadedFonts.add(asset.id);
    } catch (err) {
      console.warn(`[88CUT] Failed to load custom font "${asset.name}":`, err);
    }
  }
}
