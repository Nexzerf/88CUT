'use client';

import type {
  AppSettings,
  AspectRatio,
  ProjectMediaItem,
  ProjectRecord,
  StyleBlueprint,
  TimelineJSON,
} from '@/types/timeline';
import { AppSettingsSchema } from '@/types/timeline';
import { ALL_BUILTIN_ASSETS } from './builtin-assets';
import { BUILTIN_STYLES, CAMT_CMU_STYLE_ID } from './default-style';
import type { StyleWithMeta, VaultAssetWithUrl } from '@/store/studio-store';

const IDB_NAME = '88cut_studio_media_v1';
const IDB_STORE = 'blobs';
const LS_PROJECTS_KEY = '88cut_projects_v2';
const LS_STYLES_KEY = '88cut_styles_v2';
const LS_SETTINGS_KEY = '88cut_settings_v3';
const LS_SETTINGS_OLD_KEY = '88cut_settings_v2';
const LS_CUSTOM_ASSETS_KEY = '88cut_custom_assets_v2';

/** id -> object URL, and back, so a file always has exactly one live URL. */
const urlById = new Map<string, string>();
const idByUrl = new Map<string, string>();
const fileCache = new Map<string, File | Blob>();

let dbPromise: Promise<IDBDatabase> | null = null;

function openMediaDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = window.indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE)) req.result.createObjectStore(IDB_STORE);
    };
    req.onsuccess = () => {
      // iOS closes idle databases; reopen on the next call instead of failing forever.
      req.result.onclose = () => {
        dbPromise = null;
      };
      resolve(req.result);
    };
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  }).catch((err) => {
    dbPromise = null;
    throw err;
  });
  return dbPromise;
}

async function idb<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openMediaDb();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, mode);
    const req = run(tx.objectStore(IDB_STORE));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error ?? req.error);
    tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'));
  });
}

function registerUrl(id: string, blob: Blob): string {
  const existing = urlById.get(id);
  if (existing) return existing;
  const url = URL.createObjectURL(blob);
  urlById.set(id, url);
  idByUrl.set(url, id);
  return url;
}

/** Stores a file on this device. `persisted` is false when the disk quota is full. */
export async function saveMediaBlob(id: string, blob: File | Blob): Promise<{ url: string; persisted: boolean }> {
  fileCache.set(id, blob);
  const url = registerUrl(id, blob);
  try {
    await idb('readwrite', (store) => store.put(blob, id));
    return { url, persisted: true };
  } catch (err) {
    console.warn('[88CUT] IndexedDB save failed (file stays usable until the page is closed):', err);
    return { url, persisted: false };
  }
}

export async function getMediaBlob(id: string): Promise<Blob | null> {
  const cached = fileCache.get(id);
  if (cached) return cached;
  try {
    const blob = (await idb('readonly', (store) => store.get(id))) as Blob | undefined;
    if (!blob) return null;
    fileCache.set(id, blob);
    return blob;
  } catch {
    return null;
  }
}

export async function getMediaObjectUrl(id: string): Promise<string | null> {
  const cached = urlById.get(id);
  if (cached) return cached;
  const blob = await getMediaBlob(id);
  return blob ? registerUrl(id, blob) : null;
}

/** Original file behind a timeline `src`, whatever kind of URL it is. */
export async function getBlobForSrc(src: string): Promise<Blob | null> {
  const id = idByUrl.get(src);
  if (id) return getMediaBlob(id);
  try {
    const res = await fetch(src);
    return res.ok ? await res.blob() : null;
  } catch {
    return null;
  }
}

export async function deleteMediaBlob(id: string): Promise<void> {
  fileCache.delete(id);
  const url = urlById.get(id);
  if (url) {
    URL.revokeObjectURL(url);
    urlById.delete(id);
    idByUrl.delete(url);
  }
  await idb('readwrite', (store) => store.delete(id)).catch(() => undefined);
}

export function clientGenerateId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${rand}`;
}

export interface VideoProbe {
  durationSec: number;
  width: number;
  height: number;
  hasAudio: boolean;
}

/** Reads the container itself, which also works for recordings without a stored duration. */
async function probeContainer(file: Blob): Promise<VideoProbe | null> {
  const mb = await import('mediabunny');
  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video) return null;
    return {
      durationSec: await input.computeDuration(),
      width: await video.getDisplayWidth(),
      height: await video.getDisplayHeight(),
      hasAudio: (await input.getAudioTracks()).length > 0,
    };
  } catch {
    return null;
  } finally {
    input.dispose();
  }
}

/** Throws when the browser cannot play the file, instead of adding a clip that stays black. */
export async function probeBrowserVideo(file: Blob, url: string): Promise<VideoProbe> {
  const fromFile = await probeContainer(file);
  const video = document.createElement('video');
  video.preload = 'metadata';
  video.muted = true;
  video.playsInline = true;
  try {
    const played = await new Promise<Omit<VideoProbe, 'hasAudio'> | null>((resolve, reject) => {
      const timer = setTimeout(() => resolve(null), 12_000);
      video.onloadedmetadata = () => {
        clearTimeout(timer);
        resolve({ durationSec: video.duration, width: video.videoWidth, height: video.videoHeight });
      };
      video.onerror = () => {
        clearTimeout(timer);
        reject(new Error('unplayable'));
      };
      video.src = url;
    });
    const durationSec =
      played && Number.isFinite(played.durationSec) && played.durationSec > 0
        ? played.durationSec
        : (fromFile?.durationSec ?? 0);
    const width = played?.width || fromFile?.width || 0;
    const height = played?.height || fromFile?.height || 0;
    if (durationSec <= 0 || width <= 0 || height <= 0) throw new Error('unplayable');
    return { durationSec: Math.round(durationSec * 100) / 100, width, height, hasAudio: fromFile?.hasAudio ?? true };
  } finally {
    video.removeAttribute('src');
    video.load();
  }
}

export function resolveClipUrl(clip: ProjectMediaItem): string {
  if (clip.mediaUrl && (clip.mediaUrl.startsWith('blob:') || clip.mediaUrl.startsWith('http') || clip.mediaUrl.startsWith('/'))) {
    return clip.mediaUrl;
  }
  if (clip.filePath.startsWith('/')) return clip.filePath;
  if (clip.filePath.startsWith('idb://')) return urlById.get(clip.filePath.slice(6)) ?? '';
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
    if (raw) return AppSettingsSchema.parse(JSON.parse(raw));
    // v2 always stored the 805 MB model, even on phones, so let v3 choose per device.
    const old = JSON.parse(window.localStorage.getItem(LS_SETTINGS_OLD_KEY) ?? '{}') as Record<string, unknown>;
    delete old.asrEngine;
    return AppSettingsSchema.parse(old);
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

const IDB_SRC = 'idb://';

/** Applies `fn` to every string inside a plain JSON value. */
function mapStrings<T>(value: T, fn: (s: string) => string): T {
  if (typeof value === 'string') return fn(value) as T;
  if (Array.isArray(value)) return value.map((v) => mapStrings(v, fn)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mapStrings(v, fn)])) as T;
  }
  return value;
}

/** Puts live URLs back into a saved timeline and removes whatever lost its file. */
async function restoreTimeline(
  saved: TimelineJSON,
  legacyUrls: Map<string, string>,
): Promise<TimelineJSON | null> {
  const ids = new Set<string>();
  const normalised = mapStrings(saved, (s) => {
    const src = s.startsWith('blob:') ? (legacyUrls.has(s) ? IDB_SRC + legacyUrls.get(s) : '') : s;
    if (src.startsWith(IDB_SRC)) ids.add(src.slice(IDB_SRC.length));
    return src;
  });
  const live = new Map<string, string>();
  for (const id of ids) live.set(IDB_SRC + id, (await getMediaObjectUrl(id)) ?? '');
  const tl = mapStrings(normalised, (s) => (s.startsWith(IDB_SRC) ? (live.get(s) ?? '') : s));

  if (tl.aRollClips.length === 0 || tl.aRollClips.some((c) => !c.src)) return null;
  return {
    ...tl,
    meta: {
      ...tl.meta,
      bgRemoval: tl.meta.bgRemoval
        ? { ...tl.meta.bgRemoval, customBgUrl: tl.meta.bgRemoval.customBgUrl || null }
        : undefined,
    },
    hookIntro: tl.hookIntro && tl.hookIntro.sourceClipSrc === '' ? null : tl.hookIntro,
    bRollOverlays: tl.bRollOverlays.filter((b) => b.src),
    sfxEvents: tl.sfxEvents.filter((e) => e.src),
    bgmTrack: tl.bgmTrack?.src ? tl.bgmTrack : null,
  };
}

/** Deletes stored files that no project, style or asset uses any more. */
async function collectGarbage(projectsJson: string): Promise<void> {
  const assetsJson = window.localStorage.getItem(LS_CUSTOM_ASSETS_KEY) ?? '';
  const keys = await idb('readonly', (store) => store.getAllKeys());
  for (const key of keys) {
    const id = String(key);
    if (!projectsJson.includes(id) && !assetsJson.includes(id) && !fileCache.has(id)) await deleteMediaBlob(id);
  }
}

export async function loadStoredProjects(): Promise<ProjectRecord[]> {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LS_PROJECTS_KEY);
    if (!raw) return [];
    const projects = JSON.parse(raw) as ProjectRecord[];
    const restored: ProjectRecord[] = [];
    for (const proj of projects) {
      const legacyUrls = new Map<string, string>();
      const media: ProjectMediaItem[] = [];
      for (const m of proj.media ?? []) {
        if (m.mediaUrl?.startsWith('blob:')) legacyUrls.set(m.mediaUrl, m.id);
        // A clip whose file is gone stays listed, so the user knows what to add again.
        media.push({ ...m, mediaUrl: (await getMediaObjectUrl(m.id)) ?? undefined });
      }
      const timeline = proj.timeline ? await restoreTimeline(proj.timeline, legacyUrls) : null;
      restored.push({ ...proj, media, timeline, status: timeline ? proj.status : 'draft' });
    }
    if (projects.length > 0) void collectGarbage(raw).catch(() => undefined);
    return restored;
  } catch (err) {
    console.warn('[88CUT] Could not read saved projects:', err);
    return [];
  }
}

export function saveStoredProjects(projects: ProjectRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    const portable = projects.map((p) => ({
      ...p,
      media: p.media.map(({ mediaUrl: _live, ...m }) => m),
      // Object URLs die with the page, so files are saved by id.
      timeline: p.timeline
        ? mapStrings(p.timeline, (s) => (idByUrl.has(s) ? IDB_SRC + idByUrl.get(s) : s))
        : null,
    }));
    window.localStorage.setItem(LS_PROJECTS_KEY, JSON.stringify(portable));
  } catch (err) {
    console.warn('[88CUT] Could not save projects:', err);
  }
}

export function getStyleOrDefault(styles: StyleWithMeta[], styleId: string): StyleBlueprint {
  return (
    styles.find((s) => s.id === styleId) ??
    styles[0] ??
    BUILTIN_STYLES[0].blueprint
  );
}
