import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  AppSettingsSchema,
  AssetItemSchema,
  BatchJobRecordSchema,
  StyleBlueprintSchema,
  TimelineJSONSchema,
  type AppSettings,
  type AspectRatio,
  type AssetItem,
  type AssetType,
  type AutomationMode,
  type BatchJobRecord,
  type BatchJobStatus,
  type ProjectMediaItem,
  type ProjectRecord,
  type ProjectStatus,
  type StyleBlueprint,
  type TimelineJSON,
} from '@/types/timeline';
import { BUILTIN_STYLES, DEFAULT_STYLE_BLUEPRINT } from './default-style';
import { ensureStyleInboxDir, getStorageRoot } from './paths';

interface StoredStyleRow {
  blueprint: StyleBlueprint;
  isDefault: boolean;
  createdAt: string;
}

interface StoredIngestedFile {
  id: string;
  sourcePath: string;
  fileSignature: string;
  batchJobId: string;
  createdAt: string;
}

interface JsonStoreData {
  styles: StoredStyleRow[];
  assets: AssetItem[];
  projects: ProjectRecord[];
  settings: Partial<AppSettings>;
  batchJobs: BatchJobRecord[];
  ingestedFiles: StoredIngestedFile[];
}

const globalForStore = globalThis as unknown as {
  __88cutJsonStore?: JsonStoreData;
};

function getDbFilePath(): string {
  return path.join(getStorageRoot(), 'db', '88cut-db.json');
}

function loadStore(): JsonStoreData {
  if (globalForStore.__88cutJsonStore) return globalForStore.__88cutJsonStore;

  const filePath = getDbFilePath();
  let data: JsonStoreData = {
    styles: [],
    assets: [],
    projects: [],
    settings: {},
    batchJobs: [],
    ingestedFiles: [],
  };

  try {
    if (fs.existsSync(filePath)) {
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Partial<JsonStoreData>;
      data = {
        styles: Array.isArray(raw.styles) ? raw.styles : [],
        assets: Array.isArray(raw.assets) ? raw.assets : [],
        projects: Array.isArray(raw.projects) ? raw.projects : [],
        settings: raw.settings && typeof raw.settings === 'object' ? raw.settings : {},
        batchJobs: Array.isArray(raw.batchJobs) ? raw.batchJobs : [],
        ingestedFiles: Array.isArray(raw.ingestedFiles) ? raw.ingestedFiles : [],
      };
    }
  } catch {
    // start clean if corrupted
  }

  // Seed built-in styles
  const now = new Date().toISOString();
  const hadStyles = data.styles.length > 0;
  for (const entry of BUILTIN_STYLES) {
    const idx = data.styles.findIndex((s) => s.blueprint.id === entry.blueprint.id);
    if (idx >= 0) {
      data.styles[idx] = {
        ...data.styles[idx],
        blueprint: entry.blueprint,
      };
    } else {
      data.styles.push({
        blueprint: entry.blueprint,
        isDefault: !hadStyles && entry.isDefault,
        createdAt: now,
      });
    }
  }

  for (const row of data.styles) {
    try {
      ensureStyleInboxDir(row.blueprint.slug);
    } catch {
      // ignore on read-only environments
    }
  }

  globalForStore.__88cutJsonStore = data;
  persistStore(data);
  return data;
}

function persistStore(data: JsonStoreData): void {
  try {
    const filePath = getDbFilePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
  } catch {
    // keep in-memory store working even if filesystem is read-only
  }
}

export function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

// ============================================================================
// Styles Repository
// ============================================================================
export function listStyles(): Array<StyleBlueprint & { isDefault: boolean; createdAt: string }> {
  const store = loadStore();
  return [...store.styles]
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || b.createdAt.localeCompare(a.createdAt))
    .map((row) => ({
      ...StyleBlueprintSchema.parse(row.blueprint),
      isDefault: row.isDefault,
      createdAt: row.createdAt,
    }));
}

export function getStyleById(id: string): StyleBlueprint | null {
  const store = loadStore();
  const row = store.styles.find((s) => s.blueprint.id === id);
  return row ? StyleBlueprintSchema.parse(row.blueprint) : null;
}

export function getStyleBySlug(slug: string): StyleBlueprint | null {
  const store = loadStore();
  const row = store.styles.find((s) => s.blueprint.slug === slug);
  return row ? StyleBlueprintSchema.parse(row.blueprint) : null;
}

export function getDefaultStyle(): StyleBlueprint {
  const store = loadStore();
  const found = store.styles.find((s) => s.isDefault) ?? store.styles[0];
  return found ? StyleBlueprintSchema.parse(found.blueprint) : DEFAULT_STYLE_BLUEPRINT;
}

export function saveStyle(blueprint: StyleBlueprint, isDefault = false): StyleBlueprint {
  const validated = StyleBlueprintSchema.parse(blueprint);
  const store = loadStore();
  const now = new Date().toISOString();

  if (isDefault) {
    store.styles = store.styles.map((s) => ({ ...s, isDefault: false }));
  }

  const idx = store.styles.findIndex((s) => s.blueprint.id === validated.id);
  if (idx >= 0) {
    store.styles[idx] = {
      ...store.styles[idx],
      blueprint: validated,
      isDefault: isDefault ? true : store.styles[idx].isDefault,
    };
  } else {
    store.styles.push({
      blueprint: validated,
      isDefault,
      createdAt: now,
    });
  }

  try {
    ensureStyleInboxDir(validated.slug);
  } catch {
    // ignore
  }

  persistStore(store);
  return validated;
}

export function deleteStyle(id: string): boolean {
  const store = loadStore();
  const target = store.styles.find((s) => s.blueprint.id === id);
  if (!target || target.isDefault) return false;
  store.styles = store.styles.filter((s) => s.blueprint.id !== id);
  persistStore(store);
  return true;
}

// ============================================================================
// Assets Vault Repository
// ============================================================================
export function listAssets(type?: AssetType): AssetItem[] {
  const store = loadStore();
  const filtered = type ? store.assets.filter((a) => a.type === type) : store.assets;
  return [...filtered]
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
    .map((a) => AssetItemSchema.parse(a));
}

export function getAssetById(id: string): AssetItem | null {
  const store = loadStore();
  const found = store.assets.find((a) => a.id === id);
  return found ? AssetItemSchema.parse(found) : null;
}

export function createAsset(item: AssetItem): AssetItem {
  const validated = AssetItemSchema.parse({
    ...item,
    createdAt: item.createdAt || new Date().toISOString(),
  });
  const store = loadStore();
  store.assets.push(validated);
  persistStore(store);
  return validated;
}

export function updateAssetMetadata(
  id: string,
  patch: Partial<Pick<AssetItem, 'name' | 'durationSec' | 'bpm' | 'beatTimesSec' | 'tags' | 'mood'>>,
): AssetItem | null {
  const store = loadStore();
  const idx = store.assets.findIndex((a) => a.id === id);
  if (idx < 0) return null;
  const next = AssetItemSchema.parse({ ...store.assets[idx], ...patch });
  store.assets[idx] = next;
  persistStore(store);
  return next;
}

export function deleteAsset(id: string): AssetItem | null {
  const store = loadStore();
  const idx = store.assets.findIndex((a) => a.id === id);
  if (idx < 0) return null;
  const [removed] = store.assets.splice(idx, 1);
  persistStore(store);
  return removed;
}

// ============================================================================
// Projects Repository
// ============================================================================
export function listProjects(): ProjectRecord[] {
  const store = loadStore();
  return [...store.projects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getProjectById(id: string): ProjectRecord | null {
  const store = loadStore();
  return store.projects.find((p) => p.id === id) ?? null;
}

export function createProject(params: {
  id?: string;
  name: string;
  styleId?: string;
  aspectRatio?: AspectRatio;
  media?: ProjectMediaItem[];
  timeline?: TimelineJSON | null;
  status?: ProjectStatus;
}): ProjectRecord {
  const store = loadStore();
  const defaultStyle = getDefaultStyle();
  const now = new Date().toISOString();
  const project: ProjectRecord = {
    id: params.id || generateId('proj'),
    name: params.name,
    styleId: params.styleId || defaultStyle.id,
    aspectRatio: params.aspectRatio || defaultStyle.aspectRatio,
    media: params.media ?? [],
    timeline: params.timeline ?? null,
    status: params.status || 'draft',
    createdAt: now,
    updatedAt: now,
  };
  store.projects.push(project);
  persistStore(store);
  return project;
}

export function updateProject(
  id: string,
  patch: Partial<{
    name: string;
    styleId: string;
    aspectRatio: AspectRatio;
    media: ProjectMediaItem[];
    timeline: TimelineJSON | null;
    status: ProjectStatus;
  }>,
): ProjectRecord | null {
  const store = loadStore();
  const idx = store.projects.findIndex((p) => p.id === id);
  if (idx < 0) return null;

  const current = store.projects[idx];
  const nextTimeline = patch.timeline !== undefined ? patch.timeline : current.timeline;
  if (nextTimeline !== null) {
    TimelineJSONSchema.parse(nextTimeline);
  }

  const next: ProjectRecord = {
    ...current,
    name: patch.name ?? current.name,
    styleId: patch.styleId ?? current.styleId,
    aspectRatio: patch.aspectRatio ?? current.aspectRatio,
    media: patch.media ?? current.media,
    timeline: nextTimeline,
    status: patch.status ?? current.status,
    updatedAt: new Date().toISOString(),
  };

  store.projects[idx] = next;
  persistStore(store);
  return next;
}

export function deleteProject(id: string): boolean {
  const store = loadStore();
  const before = store.projects.length;
  store.projects = store.projects.filter((p) => p.id !== id);
  if (store.projects.length === before) return false;
  persistStore(store);
  return true;
}

// ============================================================================
// Settings Repository
// ============================================================================
export function getSettings(): AppSettings {
  const store = loadStore();
  const envDefaults: Partial<AppSettings> = {
    asrEngine: (process.env.ASR_DEFAULT_ENGINE as AppSettings['asrEngine']) || 'thonburian-whisper',
    aiProviderMode: process.env.GEMINI_API_KEY ? 'hybrid-free' : 'offline',
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
    ollamaBaseUrl: process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434',
    ollamaModel: process.env.OLLAMA_MODEL || 'qwen2.5:7b',
    googleClientId: process.env.GOOGLE_CLIENT_ID || '',
    googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
    googleRefreshToken: process.env.GOOGLE_REFRESH_TOKEN || '',
    googleDriveFolderId: process.env.GOOGLE_DRIVE_FOLDER_ID || '',
    watchFolderEnabled: process.env.WATCH_FOLDER_ENABLED !== 'false',
    automationMode:
      process.env.DEFAULT_AUTOMATION_MODE === 'full_auto' ? 'full_auto' : 'draft_only',
    webhookUrl: process.env.WEBHOOK_URL || '',
  };

  return AppSettingsSchema.parse({ ...envDefaults, ...store.settings });
}

export function updateSettings(patch: Partial<AppSettings>): AppSettings {
  const store = loadStore();
  const merged = AppSettingsSchema.parse({ ...getSettings(), ...patch });
  store.settings = merged;
  persistStore(store);
  return merged;
}

// ============================================================================
// Batch Jobs & Ingested Files Repository
// ============================================================================
export function listBatchJobs(): BatchJobRecord[] {
  const store = loadStore();
  return [...store.batchJobs]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 200)
    .map((j) => BatchJobRecordSchema.parse(j));
}

export function getBatchJobById(id: string): BatchJobRecord | null {
  const store = loadStore();
  const found = store.batchJobs.find((j) => j.id === id);
  return found ? BatchJobRecordSchema.parse(found) : null;
}

export function createBatchJob(params: {
  id?: string;
  projectId?: string | null;
  styleId: string;
  sourcePath: string;
  automationMode: AutomationMode;
  maxRetries?: number;
}): BatchJobRecord {
  const store = loadStore();
  const now = new Date().toISOString();
  const job: BatchJobRecord = BatchJobRecordSchema.parse({
    id: params.id || generateId('job'),
    projectId: params.projectId ?? null,
    styleId: params.styleId,
    sourcePath: params.sourcePath,
    automationMode: params.automationMode,
    status: 'queued',
    stage: 'Queued',
    progress: 0,
    retryCount: 0,
    maxRetries: params.maxRetries ?? 2,
    errorMessage: null,
    outputMp4Path: null,
    outputSrtPath: null,
    driveUrl: null,
    createdAt: now,
    updatedAt: now,
  });
  store.batchJobs.push(job);
  persistStore(store);
  return job;
}

export function updateBatchJob(
  id: string,
  patch: Partial<{
    projectId: string | null;
    status: BatchJobStatus;
    stage: string;
    progress: number;
    retryCount: number;
    errorMessage: string | null;
    outputMp4Path: string | null;
    outputSrtPath: string | null;
    driveUrl: string | null;
  }>,
): BatchJobRecord | null {
  const store = loadStore();
  const idx = store.batchJobs.findIndex((j) => j.id === id);
  if (idx < 0) return null;

  const current = store.batchJobs[idx];
  const next = BatchJobRecordSchema.parse({
    ...current,
    projectId: patch.projectId !== undefined ? patch.projectId : current.projectId,
    status: patch.status ?? current.status,
    stage: patch.stage ?? current.stage,
    progress: patch.progress ?? current.progress,
    retryCount: patch.retryCount ?? current.retryCount,
    errorMessage: patch.errorMessage !== undefined ? patch.errorMessage : current.errorMessage,
    outputMp4Path: patch.outputMp4Path !== undefined ? patch.outputMp4Path : current.outputMp4Path,
    outputSrtPath: patch.outputSrtPath !== undefined ? patch.outputSrtPath : current.outputSrtPath,
    driveUrl: patch.driveUrl !== undefined ? patch.driveUrl : current.driveUrl,
    updatedAt: new Date().toISOString(),
  });
  store.batchJobs[idx] = next;
  persistStore(store);
  return next;
}

export function hasIngestedSignature(fileSignature: string): boolean {
  const store = loadStore();
  return store.ingestedFiles.some((f) => f.fileSignature === fileSignature);
}

export function recordIngestedFile(params: {
  sourcePath: string;
  fileSignature: string;
  batchJobId: string;
}): void {
  const store = loadStore();
  if (store.ingestedFiles.some((f) => f.fileSignature === params.fileSignature)) return;
  store.ingestedFiles.push({
    id: generateId('ing'),
    sourcePath: params.sourcePath,
    fileSignature: params.fileSignature,
    batchJobId: params.batchJobId,
    createdAt: new Date().toISOString(),
  });
  persistStore(store);
}

export function getNextQueuedBatchJob(): BatchJobRecord | null {
  const store = loadStore();
  const queued = store.batchJobs
    .filter((j) => j.status === 'queued')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return queued[0] ? BatchJobRecordSchema.parse(queued[0]) : null;
}

export function recoverInterruptedBatchJobs(): number {
  const store = loadStore();
  const now = new Date().toISOString();
  let recovered = 0;

  store.batchJobs = store.batchJobs.map((job) => {
    if (!['processing', 'rendering', 'uploading'].includes(job.status)) return job;
    recovered++;
    const nextRetry = job.retryCount + 1;
    if (nextRetry >= job.maxRetries) {
      return {
        ...job,
        status: 'failed' as const,
        stage: 'Failed (Interrupted)',
        retryCount: nextRetry,
        errorMessage: 'Job interrupted before completion and exceeded max retries',
        updatedAt: now,
      };
    }
    return {
      ...job,
      status: 'queued' as const,
      stage: 'Re-queued after restart',
      progress: 0,
      retryCount: nextRetry,
      updatedAt: now,
    };
  });

  if (recovered > 0) persistStore(store);
  return recovered;
}
