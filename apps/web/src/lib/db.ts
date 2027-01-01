import crypto from 'node:crypto';
import path from 'node:path';
import Database from 'better-sqlite3';
import {
  AppSettingsSchema,
  AssetItemSchema,
  BatchJobRecordSchema,
  ProjectMediaItemSchema,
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

const globalForDb = globalThis as unknown as {
  __88cutDb?: Database.Database;
};

export function getDb(): Database.Database {
  if (globalForDb.__88cutDb) return globalForDb.__88cutDb;

  const dbPath = path.join(getStorageRoot(), 'db', '88cut.sqlite');
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');

  initializeSchema(db);
  seedDefaults(db);

  globalForDb.__88cutDb = db;
  return db;
}

function initializeSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      styleId TEXT NOT NULL,
      aspectRatio TEXT NOT NULL DEFAULT '9:16',
      mediaJson TEXT NOT NULL DEFAULT '[]',
      timelineJson TEXT,
      status TEXT NOT NULL DEFAULT 'draft',
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS styles (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      blueprintJson TEXT NOT NULL,
      isDefault INTEGER NOT NULL DEFAULT 0,
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS assets (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      name TEXT NOT NULL,
      filePath TEXT NOT NULL,
      metadataJson TEXT NOT NULL DEFAULT '{}',
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS batch_jobs (
      id TEXT PRIMARY KEY,
      projectId TEXT,
      styleId TEXT NOT NULL,
      sourcePath TEXT NOT NULL,
      automationMode TEXT NOT NULL DEFAULT 'draft_only',
      status TEXT NOT NULL DEFAULT 'queued',
      stage TEXT NOT NULL DEFAULT 'Queued',
      progress REAL NOT NULL DEFAULT 0,
      retryCount INTEGER NOT NULL DEFAULT 0,
      maxRetries INTEGER NOT NULL DEFAULT 2,
      errorMessage TEXT,
      outputMp4Path TEXT,
      outputSrtPath TEXT,
      driveUrl TEXT,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ingested_files (
      id TEXT PRIMARY KEY,
      sourcePath TEXT NOT NULL,
      fileSignature TEXT NOT NULL UNIQUE,
      batchJobId TEXT NOT NULL,
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      valueJson TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_batch_jobs_status ON batch_jobs(status, createdAt);
    CREATE INDEX IF NOT EXISTS idx_assets_type ON assets(type, createdAt);
  `);
}

function seedDefaults(db: Database.Database): void {
  const existing = db.prepare('SELECT COUNT(*) as count FROM styles').get() as { count: number };
  const now = new Date().toISOString();
  const stmt = db.prepare(
    `INSERT INTO styles (id, slug, name, blueprintJson, isDefault, createdAt)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       blueprintJson = excluded.blueprintJson`,
  );

  for (const entry of BUILTIN_STYLES) {
    stmt.run(
      entry.blueprint.id,
      entry.blueprint.slug,
      entry.blueprint.name,
      JSON.stringify(entry.blueprint),
      existing.count === 0 && entry.isDefault ? 1 : 0,
      now,
    );
  }

  // Ensure every saved style has its inbox folder ready
  const allStyles = db.prepare('SELECT slug FROM styles').all() as Array<{ slug: string }>;
  for (const row of allStyles) {
    try {
      ensureStyleInboxDir(row.slug);
    } catch {
      // ignore invalid legacy slug
    }
  }
}

export function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

// ============================================================================
// Styles Repository
// ============================================================================
export function listStyles(): Array<StyleBlueprint & { isDefault: boolean; createdAt: string }> {
  const db = getDb();
  const rows = db
    .prepare('SELECT id, slug, name, blueprintJson, isDefault, createdAt FROM styles ORDER BY isDefault DESC, createdAt DESC')
    .all() as Array<{
    id: string;
    slug: string;
    name: string;
    blueprintJson: string;
    isDefault: number;
    createdAt: string;
  }>;

  return rows.map((row) => {
    const parsed = StyleBlueprintSchema.parse(JSON.parse(row.blueprintJson));
    return {
      ...parsed,
      isDefault: row.isDefault === 1,
      createdAt: row.createdAt,
    };
  });
}

export function getStyleById(id: string): StyleBlueprint | null {
  const db = getDb();
  const row = db.prepare('SELECT blueprintJson FROM styles WHERE id = ?').get(id) as
    | { blueprintJson: string }
    | undefined;
  if (!row) return null;
  return StyleBlueprintSchema.parse(JSON.parse(row.blueprintJson));
}

export function getStyleBySlug(slug: string): StyleBlueprint | null {
  const db = getDb();
  const row = db.prepare('SELECT blueprintJson FROM styles WHERE slug = ?').get(slug) as
    | { blueprintJson: string }
    | undefined;
  if (!row) return null;
  return StyleBlueprintSchema.parse(JSON.parse(row.blueprintJson));
}

export function getDefaultStyle(): StyleBlueprint {
  const db = getDb();
  const row = db
    .prepare('SELECT blueprintJson FROM styles ORDER BY isDefault DESC, createdAt ASC LIMIT 1')
    .get() as { blueprintJson: string } | undefined;
  if (!row) return DEFAULT_STYLE_BLUEPRINT;
  return StyleBlueprintSchema.parse(JSON.parse(row.blueprintJson));
}

export function saveStyle(blueprint: StyleBlueprint, isDefault = false): StyleBlueprint {
  const validated = StyleBlueprintSchema.parse(blueprint);
  const db = getDb();
  const now = new Date().toISOString();

  const tx = db.transaction(() => {
    if (isDefault) {
      db.prepare('UPDATE styles SET isDefault = 0').run();
    }
    db.prepare(
      `INSERT INTO styles (id, slug, name, blueprintJson, isDefault, createdAt)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         slug = excluded.slug,
         name = excluded.name,
         blueprintJson = excluded.blueprintJson,
         isDefault = CASE WHEN excluded.isDefault = 1 THEN 1 ELSE styles.isDefault END`,
    ).run(
      validated.id,
      validated.slug,
      validated.name,
      JSON.stringify(validated),
      isDefault ? 1 : 0,
      now,
    );
  });
  tx();

  ensureStyleInboxDir(validated.slug);
  return validated;
}

export function deleteStyle(id: string): boolean {
  const db = getDb();
  const row = db.prepare('SELECT isDefault FROM styles WHERE id = ?').get(id) as
    | { isDefault: number }
    | undefined;
  if (!row || row.isDefault === 1) return false;
  const info = db.prepare('DELETE FROM styles WHERE id = ?').run(id);
  return info.changes > 0;
}

// ============================================================================
// Assets Vault Repository
// ============================================================================
export function listAssets(type?: AssetType): AssetItem[] {
  const db = getDb();
  const rows = (
    type
      ? db.prepare('SELECT * FROM assets WHERE type = ? ORDER BY createdAt DESC').all(type)
      : db.prepare('SELECT * FROM assets ORDER BY createdAt DESC').all()
  ) as Array<{
    id: string;
    type: string;
    name: string;
    filePath: string;
    metadataJson: string;
    createdAt: string;
  }>;

  return rows.map((row) => {
    const meta = JSON.parse(row.metadataJson || '{}') as Partial<AssetItem>;
    return AssetItemSchema.parse({
      id: row.id,
      type: row.type,
      name: row.name,
      filePath: row.filePath,
      durationSec: meta.durationSec,
      bpm: meta.bpm,
      beatTimesSec: meta.beatTimesSec,
      tags: meta.tags ?? [],
      mood: meta.mood,
      createdAt: row.createdAt,
    });
  });
}

export function getAssetById(id: string): AssetItem | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM assets WHERE id = ?').get(id) as
    | {
        id: string;
        type: string;
        name: string;
        filePath: string;
        metadataJson: string;
        createdAt: string;
      }
    | undefined;
  if (!row) return null;
  const meta = JSON.parse(row.metadataJson || '{}') as Partial<AssetItem>;
  return AssetItemSchema.parse({
    id: row.id,
    type: row.type,
    name: row.name,
    filePath: row.filePath,
    durationSec: meta.durationSec,
    bpm: meta.bpm,
    beatTimesSec: meta.beatTimesSec,
    tags: meta.tags ?? [],
    mood: meta.mood,
    createdAt: row.createdAt,
  });
}

export function createAsset(item: AssetItem): AssetItem {
  const validated = AssetItemSchema.parse(item);
  const db = getDb();
  const now = validated.createdAt || new Date().toISOString();
  const metadataJson = JSON.stringify({
    durationSec: validated.durationSec,
    bpm: validated.bpm,
    beatTimesSec: validated.beatTimesSec,
    tags: validated.tags,
    mood: validated.mood,
  });

  db.prepare(
    `INSERT INTO assets (id, type, name, filePath, metadataJson, createdAt)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(validated.id, validated.type, validated.name, validated.filePath, metadataJson, now);

  return { ...validated, createdAt: now };
}

export function updateAssetMetadata(
  id: string,
  patch: Partial<Pick<AssetItem, 'name' | 'durationSec' | 'bpm' | 'beatTimesSec' | 'tags' | 'mood'>>,
): AssetItem | null {
  const current = getAssetById(id);
  if (!current) return null;
  const next: AssetItem = AssetItemSchema.parse({
    ...current,
    ...patch,
  });
  const db = getDb();
  const metadataJson = JSON.stringify({
    durationSec: next.durationSec,
    bpm: next.bpm,
    beatTimesSec: next.beatTimesSec,
    tags: next.tags,
    mood: next.mood,
  });
  db.prepare('UPDATE assets SET name = ?, metadataJson = ? WHERE id = ?').run(
    next.name,
    metadataJson,
    id,
  );
  return next;
}

export function deleteAsset(id: string): AssetItem | null {
  const current = getAssetById(id);
  if (!current) return null;
  const db = getDb();
  db.prepare('DELETE FROM assets WHERE id = ?').run(id);
  return current;
}

// ============================================================================
// Projects Repository
// ============================================================================
function mapProjectRow(row: {
  id: string;
  name: string;
  styleId: string;
  aspectRatio: string;
  mediaJson: string;
  timelineJson: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
}): ProjectRecord {
  const media = (JSON.parse(row.mediaJson || '[]') as unknown[]).map((m) =>
    ProjectMediaItemSchema.parse(m),
  );
  const timeline = row.timelineJson ? TimelineJSONSchema.parse(JSON.parse(row.timelineJson)) : null;
  return {
    id: row.id,
    name: row.name,
    styleId: row.styleId,
    aspectRatio: (row.aspectRatio === '16:9' ? '16:9' : '9:16') as AspectRatio,
    media,
    timeline,
    status: row.status as ProjectStatus,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function listProjects(): ProjectRecord[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM projects ORDER BY updatedAt DESC').all() as Array<{
    id: string;
    name: string;
    styleId: string;
    aspectRatio: string;
    mediaJson: string;
    timelineJson: string | null;
    status: string;
    createdAt: string;
    updatedAt: string;
  }>;
  return rows.map(mapProjectRow);
}

export function getProjectById(id: string): ProjectRecord | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as
    | {
        id: string;
        name: string;
        styleId: string;
        aspectRatio: string;
        mediaJson: string;
        timelineJson: string | null;
        status: string;
        createdAt: string;
        updatedAt: string;
      }
    | undefined;
  return row ? mapProjectRow(row) : null;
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
  const db = getDb();
  const defaultStyle = getDefaultStyle();
  const id = params.id || generateId('proj');
  const now = new Date().toISOString();
  const styleId = params.styleId || defaultStyle.id;
  const aspectRatio = params.aspectRatio || defaultStyle.aspectRatio;
  const media = params.media ?? [];
  const timeline = params.timeline ?? null;
  const status = params.status || 'draft';

  db.prepare(
    `INSERT INTO projects (id, name, styleId, aspectRatio, mediaJson, timelineJson, status, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    params.name,
    styleId,
    aspectRatio,
    JSON.stringify(media),
    timeline ? JSON.stringify(timeline) : null,
    status,
    now,
    now,
  );

  return getProjectById(id)!;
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
  const current = getProjectById(id);
  if (!current) return null;

  const nextName = patch.name ?? current.name;
  const nextStyleId = patch.styleId ?? current.styleId;
  const nextAspectRatio = patch.aspectRatio ?? current.aspectRatio;
  const nextMedia = patch.media ?? current.media;
  const nextTimeline = patch.timeline !== undefined ? patch.timeline : current.timeline;
  const nextStatus = patch.status ?? current.status;
  const updatedAt = new Date().toISOString();

  if (nextTimeline !== null) {
    TimelineJSONSchema.parse(nextTimeline);
  }

  const db = getDb();
  db.prepare(
    `UPDATE projects
     SET name = ?, styleId = ?, aspectRatio = ?, mediaJson = ?, timelineJson = ?, status = ?, updatedAt = ?
     WHERE id = ?`,
  ).run(
    nextName,
    nextStyleId,
    nextAspectRatio,
    JSON.stringify(nextMedia),
    nextTimeline ? JSON.stringify(nextTimeline) : null,
    nextStatus,
    updatedAt,
    id,
  );

  return getProjectById(id);
}

export function deleteProject(id: string): boolean {
  const db = getDb();
  const info = db.prepare('DELETE FROM projects WHERE id = ?').run(id);
  return info.changes > 0;
}

// ============================================================================
// Settings Repository
// ============================================================================
export function getSettings(): AppSettings {
  const db = getDb();
  const rows = db.prepare('SELECT key, valueJson FROM settings').all() as Array<{
    key: string;
    valueJson: string;
  }>;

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

  const stored: Record<string, unknown> = { ...envDefaults };
  for (const row of rows) {
    try {
      stored[row.key] = JSON.parse(row.valueJson);
    } catch {
      // ignore corrupted key
    }
  }

  return AppSettingsSchema.parse(stored);
}

export function updateSettings(patch: Partial<AppSettings>): AppSettings {
  const current = getSettings();
  const merged = AppSettingsSchema.parse({ ...current, ...patch });
  const db = getDb();
  const stmt = db.prepare(
    `INSERT INTO settings (key, valueJson) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET valueJson = excluded.valueJson`,
  );
  const tx = db.transaction(() => {
    for (const [k, v] of Object.entries(merged)) {
      stmt.run(k, JSON.stringify(v));
    }
  });
  tx();
  return merged;
}

// ============================================================================
// Batch Jobs & Ingested Files Repository
// ============================================================================
export function listBatchJobs(): BatchJobRecord[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM batch_jobs ORDER BY createdAt DESC LIMIT 200')
    .all() as unknown[];
  return rows.map((r) => BatchJobRecordSchema.parse(r));
}

export function getBatchJobById(id: string): BatchJobRecord | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM batch_jobs WHERE id = ?').get(id);
  return row ? BatchJobRecordSchema.parse(row) : null;
}

export function createBatchJob(params: {
  id?: string;
  projectId?: string | null;
  styleId: string;
  sourcePath: string;
  automationMode: AutomationMode;
  maxRetries?: number;
}): BatchJobRecord {
  const db = getDb();
  const id = params.id || generateId('job');
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO batch_jobs (
      id, projectId, styleId, sourcePath, automationMode, status, stage, progress,
      retryCount, maxRetries, errorMessage, outputMp4Path, outputSrtPath, driveUrl, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, 'queued', 'Queued', 0, 0, ?, NULL, NULL, NULL, NULL, ?, ?)`,
  ).run(
    id,
    params.projectId ?? null,
    params.styleId,
    params.sourcePath,
    params.automationMode,
    params.maxRetries ?? 2,
    now,
    now,
  );
  return getBatchJobById(id)!;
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
  const current = getBatchJobById(id);
  if (!current) return null;

  const updatedAt = new Date().toISOString();
  const db = getDb();
  db.prepare(
    `UPDATE batch_jobs SET
      projectId = ?,
      status = ?,
      stage = ?,
      progress = ?,
      retryCount = ?,
      errorMessage = ?,
      outputMp4Path = ?,
      outputSrtPath = ?,
      driveUrl = ?,
      updatedAt = ?
     WHERE id = ?`,
  ).run(
    patch.projectId !== undefined ? patch.projectId : current.projectId,
    patch.status ?? current.status,
    patch.stage ?? current.stage,
    patch.progress ?? current.progress,
    patch.retryCount ?? current.retryCount,
    patch.errorMessage !== undefined ? patch.errorMessage : current.errorMessage,
    patch.outputMp4Path !== undefined ? patch.outputMp4Path : current.outputMp4Path,
    patch.outputSrtPath !== undefined ? patch.outputSrtPath : current.outputSrtPath,
    patch.driveUrl !== undefined ? patch.driveUrl : current.driveUrl,
    updatedAt,
    id,
  );

  return getBatchJobById(id);
}

export function hasIngestedSignature(fileSignature: string): boolean {
  const db = getDb();
  const row = db
    .prepare('SELECT id FROM ingested_files WHERE fileSignature = ?')
    .get(fileSignature);
  return Boolean(row);
}

export function recordIngestedFile(params: {
  sourcePath: string;
  fileSignature: string;
  batchJobId: string;
}): void {
  const db = getDb();
  db.prepare(
    `INSERT OR IGNORE INTO ingested_files (id, sourcePath, fileSignature, batchJobId, createdAt)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(
    generateId('ing'),
    params.sourcePath,
    params.fileSignature,
    params.batchJobId,
    new Date().toISOString(),
  );
}

export function getNextQueuedBatchJob(): BatchJobRecord | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT * FROM batch_jobs
       WHERE status = 'queued'
       ORDER BY createdAt ASC
       LIMIT 1`,
    )
    .get();
  return row ? BatchJobRecordSchema.parse(row) : null;
}

export function recoverInterruptedBatchJobs(): number {
  const db = getDb();
  const stuck = db
    .prepare(
      `SELECT * FROM batch_jobs WHERE status IN ('processing', 'rendering', 'uploading')`,
    )
    .all() as Array<{
    id: string;
    retryCount: number;
    maxRetries: number;
  }>;

  const now = new Date().toISOString();
  let recovered = 0;
  for (const job of stuck) {
    const nextRetry = job.retryCount + 1;
    if (nextRetry >= job.maxRetries) {
      db.prepare(
        `UPDATE batch_jobs
         SET status = 'failed', stage = 'Failed (Interrupted)', retryCount = ?,
             errorMessage = 'Job interrupted before completion and exceeded max retries', updatedAt = ?
         WHERE id = ?`,
      ).run(nextRetry, now, job.id);
    } else {
      db.prepare(
        `UPDATE batch_jobs
         SET status = 'queued', stage = 'Re-queued after restart', progress = 0,
             retryCount = ?, updatedAt = ?
         WHERE id = ?`,
      ).run(nextRetry, now, job.id);
    }
    recovered++;
  }
  return recovered;
}
