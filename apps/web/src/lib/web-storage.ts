'use client';

import type {
  AppSettings,
  AspectRatio,
  ProjectMediaItem,
  ProjectRecord,
  StyleBlueprint,
} from '@/types/timeline';
import { AppSettingsSchema } from '@/types/timeline';
import { ALL_BUILTIN_ASSETS } from './builtin-assets';
import { BUILTIN_STYLES, CAMT_CMU_STYLE_ID } from './default-style';
import type { StyleWithMeta, VaultAssetWithUrl } from '@/store/studio-store';

const IDB_NAME = '88cut_studio_media_v1';
const IDB_STORE = 'blobs';
const LS_PROJECTS_KEY = '88cut_projects_v2';
const LS_STYLES_KEY = '88cut_styles_v2';
const LS_SETTINGS_KEY = '88cut_settings_v2';
const LS_CUSTOM_ASSETS_KEY = '88cut_custom_assets_v2';

// In-memory cache of active object URLs so we don't leak or regenerate them
const objectUrlCache = new Map<string, string>();
const fileCache = new Map<string, File | Blob>();

function openMediaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = window.indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function saveMediaBlob(id: string, blob: File | Blob): Promise<string> {
  fileCache.set(id, blob);
  const existing = objectUrlCache.get(id);
  if (existing) URL.revokeObjectURL(existing);
  const url = URL.createObjectURL(blob);
  objectUrlCache.set(id, url);

  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(blob, id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('[88CUT] IndexedDB save skipped (still available in current session):', err);
  }
  return url;
}

export async function getMediaBlob(id: string): Promise<Blob | null> {
  const cached = fileCache.get(id);
  if (cached) return cached;
  try {
    const db = await openMediaDb();
    const blob = await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(id);
      req.onsuccess = () => resolve((req.result as Blob | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    if (blob) {
      fileCache.set(id, blob);
      if (!objectUrlCache.has(id)) {
        objectUrlCache.set(id, URL.createObjectURL(blob));
      }
    }
    return blob;
  } catch {
    return null;
  }
}

export async function getMediaObjectUrl(id: string): Promise<string | null> {
  const cached = objectUrlCache.get(id);
  if (cached) return cached;
  const blob = await getMediaBlob(id);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  objectUrlCache.set(id, url);
  return url;
}

export async function deleteMediaBlob(id: string): Promise<void> {
  fileCache.delete(id);
  const url = objectUrlCache.get(id);
  if (url) {
    URL.revokeObjectURL(url);
    objectUrlCache.delete(id);
  }
  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

export function clientGenerateId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${rand}`;
}

export function probeBrowserVideo(file: File, url: string): Promise<{
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
}> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    const cleanup = () => {
      video.removeAttribute('src');
      video.load();
    };

    const timer = setTimeout(() => {
      cleanup();
      resolve({ durationSec: 8, width: 1080, height: 1920, fps: 30, hasAudio: true });
    }, 6000);

    video.onloadedmetadata = () => {
      clearTimeout(timer);
      const durationSec =
        Number.isFinite(video.duration) && video.duration > 0
          ? Math.round(video.duration * 100) / 100
          : 8;
      const width = video.videoWidth || 1080;
      const height = video.videoHeight || 1920;
      cleanup();
      resolve({
        durationSec,
        width,
        height,
        fps: 30,
        hasAudio: true,
      });
    };

    video.onerror = () => {
      clearTimeout(timer);
      cleanup();
      resolve({ durationSec: 8, width: 1080, height: 1920, fps: 30, hasAudio: true });
    };

    video.src = url;
  });
}

export function resolveClipUrl(clip: ProjectMediaItem): string {
  if (clip.mediaUrl && (clip.mediaUrl.startsWith('blob:') || clip.mediaUrl.startsWith('http') || clip.mediaUrl.startsWith('/'))) {
    return clip.mediaUrl;
  }
  const cached = objectUrlCache.get(clip.id);
  if (cached) return cached;
  if (clip.filePath.startsWith('/')) return clip.filePath;
  if (clip.filePath.startsWith('idb://')) {
    return objectUrlCache.get(clip.filePath.slice(6)) ?? '';
  }
  return `/api/media/${clip.filePath.split('/').map(encodeURIComponent).join('/')}`;
}

export function createClientProject(name: string, styleId = CAMT_CMU_STYLE_ID, aspectRatio: AspectRatio = '9:16'): ProjectRecord {
  const now = new Date().toISOString();
  return {
    id: clientGenerateId('proj'),
    name,
    styleId,
    aspectRatio,
    media: [],
    timeline: null,
    status: 'draft',
    createdAt: now,
    updatedAt: now,
  };
}

export function loadStoredSettings(): AppSettings {
  if (typeof window === 'undefined') return AppSettingsSchema.parse({});
  try {
    const raw = window.localStorage.getItem(LS_SETTINGS_KEY);
    if (!raw) return AppSettingsSchema.parse({});
    return AppSettingsSchema.parse(JSON.parse(raw));
  } catch {
    return AppSettingsSchema.parse({});
  }
}

export function saveStoredSettings(settings: AppSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LS_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore quota
  }
}

export function loadStoredStyles(): StyleWithMeta[] {
  const builtins: StyleWithMeta[] = BUILTIN_STYLES.map((b) => ({
    ...b.blueprint,
    isDefault: b.isDefault,
    createdAt: '2026-01-01T00:00:00.000Z',
  }));
  if (typeof window === 'undefined') return builtins;
  try {
    const raw = window.localStorage.getItem(LS_STYLES_KEY);
    if (!raw) return builtins;
    const saved = JSON.parse(raw) as StyleWithMeta[];
    const savedCustom = saved.filter(
      (s) => !builtins.some((b) => b.id === s.id),
    );
    return [...builtins, ...savedCustom];
  } catch {
    return builtins;
  }
}

export function saveStoredStyles(styles: StyleWithMeta[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LS_STYLES_KEY, JSON.stringify(styles));
  } catch {
    // ignore
  }
}

export async function loadStoredCustomAssets(): Promise<VaultAssetWithUrl[]> {
  if (typeof window === 'undefined') return [...ALL_BUILTIN_ASSETS];
  let custom: VaultAssetWithUrl[] = [];
  try {
    const raw = window.localStorage.getItem(LS_CUSTOM_ASSETS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as VaultAssetWithUrl[];
      const rehydrated: VaultAssetWithUrl[] = [];
      for (const item of parsed) {
        const url = await getMediaObjectUrl(item.id);
        if (url) {
          rehydrated.push({ ...item, url });
        }
      }
      custom = rehydrated;
    }
  } catch {
    custom = [];
  }
  return [...ALL_BUILTIN_ASSETS, ...custom];
}

export function saveStoredCustomAssets(assets: VaultAssetWithUrl[]): void {
  if (typeof window === 'undefined') return;
  try {
    const customOnly = assets.filter((a) => !a.id.startsWith('builtin-'));
    window.localStorage.setItem(LS_CUSTOM_ASSETS_KEY, JSON.stringify(customOnly));
  } catch {
    // ignore
  }
}

export async function loadStoredProjects(): Promise<ProjectRecord[]> {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LS_PROJECTS_KEY);
    if (!raw) return [];
    const projects = JSON.parse(raw) as ProjectRecord[];
    const rehydrated: ProjectRecord[] = [];
    for (const proj of projects) {
      const urlMap = new Map<string, string>();
      const media: ProjectMediaItem[] = [];
      for (const m of proj.media ?? []) {
        const restoredUrl = await getMediaObjectUrl(m.id);
        if (restoredUrl) {
          urlMap.set(m.id, restoredUrl);
          if (m.mediaUrl) urlMap.set(m.mediaUrl, restoredUrl);
          media.push({ ...m, mediaUrl: restoredUrl });
        }
      }

      // Re-point any old blob: URLs inside saved timeline to freshly restored URLs
      let timeline = proj.timeline;
      if (timeline) {
        const fixSrc = (src: string, fallbackIdx = 0): string => {
          if (!src.startsWith('blob:')) return src;
          const mapped = urlMap.get(src);
          if (mapped) return mapped;
          return media[fallbackIdx]?.mediaUrl ?? src;
        };
        const aRollMedia = media.filter((m) => m.role === 'a-roll');
        const bRollMedia = media.filter((m) => m.role === 'b-roll');
        timeline = {
          ...timeline,
          hookIntro: timeline.hookIntro
            ? {
                ...timeline.hookIntro,
                sourceClipSrc: timeline.hookIntro.sourceClipSrc
                  ? fixSrc(timeline.hookIntro.sourceClipSrc, 0)
                  : aRollMedia[0]?.mediaUrl ?? media[0]?.mediaUrl,
              }
            : null,
          aRollClips: timeline.aRollClips.map((c, idx) => ({
            ...c,
            src: fixSrc(c.src, Math.min(idx, Math.max(0, media.length - 1))),
          })),
          bRollOverlays: timeline.bRollOverlays.map((b, idx) => ({
            ...b,
            src: b.src.startsWith('blob:')
              ? urlMap.get(b.src) ?? bRollMedia[idx % Math.max(1, bRollMedia.length)]?.mediaUrl ?? b.src
              : b.src,
          })),
        };
      }

      rehydrated.push({
        ...proj,
        media,
        timeline,
      });
    }
    return rehydrated;
  } catch {
    return [];
  }
}

export function saveStoredProjects(projects: ProjectRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LS_PROJECTS_KEY, JSON.stringify(projects));
  } catch {
    // ignore quota
  }
}

export function getStyleOrDefault(styles: StyleWithMeta[], styleId: string): StyleBlueprint {
  return (
    styles.find((s) => s.id === styleId) ??
    styles[0] ??
    BUILTIN_STYLES[0].blueprint
  );
}
