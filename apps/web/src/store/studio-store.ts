'use client';

import { create } from 'zustand';
import type {
  AppSettings,
  AspectRatio,
  AssetItem,
  BatchJobRecord,
  ProjectRecord,
  StyleBlueprint,
  TimelineJSON,
} from '@/types/timeline';
import { getTimelineSpan } from '@/lib/timeline-math';
import {
  saveStoredCustomAssets,
  saveStoredProjects,
  saveStoredSettings,
  saveStoredStyles,
} from '@/lib/web-storage';

export interface VaultAssetWithUrl extends AssetItem {
  url: string;
  builtin?: boolean;
}

export interface StyleWithMeta extends StyleBlueprint {
  isDefault?: boolean;
  createdAt?: string;
}

export interface QueueState {
  jobs: BatchJobRecord[];
  activeJobId: string | null;
  watcherActive: boolean;
  queuePaused: boolean;
  automationMode: 'full_auto' | 'draft_only';
}

export interface SelectedTimelineItem {
  kind: 'aroll' | 'broll' | 'sfx' | 'caption' | 'sticker';
  id: string;
}

export type JobStep = 'analyze' | 'clean' | 'model' | 'transcribe' | 'compose' | 'render';

/** One run of the editor, from dropping clips to the finished file. */
export interface JobState {
  status: 'idle' | 'running' | 'failed';
  steps: JobStep[];
  step: JobStep;
  label: string;
  detail: string;
  /** Overall progress, 0-100. Never goes backwards within a job. */
  progress: number;
  error: string | null;
}

export interface RenderResult {
  projectId: string;
  /** The exact timeline this file was made from, to know when it is out of date. */
  timeline: TimelineJSON;
  url: string;
  blob: Blob;
  fileName: string;
  srtUrl: string;
  srtFileName: string;
  mimeType: string;
  width: number;
  height: number;
  durationSec: number;
}

/** Sending the finished clip to Google Drive. Belongs to the current `result`. */
export interface DeliveryState {
  status: 'idle' | 'sending' | 'done' | 'failed';
  progress: number;
  link: string | null;
  error: string | null;
}

const NOT_SENT: DeliveryState = { status: 'idle', progress: 0, link: null, error: null };

export interface Notice {
  id: number;
  kind: 'info' | 'error' | 'success';
  text: string;
}

export type LeftTab = 'media' | 'styles' | 'vault';
export type RightTab = 'captions' | 'director' | 'stickers' | 'audio';
export type MobileStudioTab = 'clips' | 'captions' | 'edit' | 'timeline';

const IDLE_JOB: JobState = {
  status: 'idle',
  steps: [],
  step: 'analyze',
  label: '',
  detail: '',
  progress: 0,
  error: null,
};

interface StudioStore {
  booted: boolean;

  // Core domain state
  projects: ProjectRecord[];
  activeProjectId: string | null;
  styles: StyleWithMeta[];
  assets: VaultAssetWithUrl[];
  settings: AppSettings | null;
  queue: QueueState;
  scriptDraft: string;

  // Timeline undo/redo stacks (per active project)
  past: TimelineJSON[];
  future: TimelineJSON[];

  // Playback & Stage controls
  currentFrame: number;
  isPlaying: boolean;
  playbackRate: number;
  showSafeZone: boolean;
  theme: 'dark' | 'light';
  timelineZoom: number; // pixels per second

  // Workspace panels & drawers
  leftTab: LeftTab;
  leftCollapsed: boolean;
  rightTab: RightTab;
  mobileTab: MobileStudioTab;
  queueDrawerOpen: boolean;
  settingsOpen: boolean;
  selectedItem: SelectedTimelineItem | null;

  // Active operation states
  job: JobState;
  result: RenderResult | null;
  resultOpen: boolean;
  drive: { configured: boolean; connected: boolean };
  delivery: DeliveryState;
  importing: number;
  notice: Notice | null;
  /** Render straight after the cut, so dropping clips ends in a finished file. */
  autoRender: boolean;

  // Setters & Actions
  setInitialData: (payload: {
    projects: ProjectRecord[];
    styles: StyleWithMeta[];
    assets: VaultAssetWithUrl[];
    settings: AppSettings;
  }) => void;
  setProjects: (projects: ProjectRecord[]) => void;
  setActiveProjectId: (id: string | null) => void;
  upsertProject: (project: ProjectRecord, resetHistory?: boolean) => void;
  /** Changes a project as it is now, so slow work never overwrites newer edits. */
  patchProject: (id: string, patch: (p: ProjectRecord) => Partial<ProjectRecord>) => void;
  deleteProject: (id: string) => void;
  setStyles: (styles: StyleWithMeta[]) => void;
  setAssets: (assets: VaultAssetWithUrl[]) => void;
  setSettings: (settings: AppSettings) => void;
  setQueue: (queue: QueueState) => void;
  setScriptDraft: (text: string) => void;

  // Timeline mutation with Undo/Redo + auto-persist hook
  mutateTimeline: (updater: (tl: TimelineJSON) => TimelineJSON, mergeKey?: string) => void;
  undo: () => void;
  redo: () => void;

  // Playback & UI setters
  setCurrentFrame: (frame: number) => void;
  setIsPlaying: (playing: boolean) => void;
  setPlaybackRate: (rate: number) => void;
  setShowSafeZone: (v: boolean) => void;
  toggleTheme: () => void;
  setTimelineZoom: (z: number) => void;
  setLeftTab: (tab: LeftTab) => void;
  setLeftCollapsed: (v: boolean) => void;
  setRightTab: (tab: RightTab) => void;
  setMobileTab: (tab: MobileStudioTab) => void;
  setQueueDrawerOpen: (v: boolean) => void;
  setSettingsOpen: (v: boolean) => void;
  setSelectedItem: (item: SelectedTimelineItem | null) => void;
  setJob: (patch: Partial<JobState>) => void;
  clearJob: () => void;
  setResult: (result: RenderResult | null) => void;
  setResultOpen: (open: boolean) => void;
  setDrive: (drive: { configured: boolean; connected: boolean }) => void;
  setDelivery: (delivery: DeliveryState) => void;
  setImporting: (remaining: number) => void;
  notify: (kind: Notice['kind'], text: string) => void;
  dismissNotice: () => void;
  setAutoRender: (v: boolean) => void;
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;
let pendingProjects: ProjectRecord[] | null = null;

function flushPersist() {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = null;
  if (pendingProjects) saveStoredProjects(pendingProjects);
  pendingProjects = null;
}

function schedulePersistProjects(projects: ProjectRecord[]) {
  pendingProjects = projects;
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(flushPersist, 300);
}

if (typeof window !== 'undefined') {
  // Phones kill background tabs without warning, so save as soon as the page is hidden.
  window.addEventListener('pagehide', flushPersist);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushPersist();
  });
}

function readPref(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function savePref(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Private mode: the choice simply lasts for this visit.
  }
}

/** Style and ratio belong to the timeline, so undo brings them back too. */
function withTimeline(project: ProjectRecord, timeline: TimelineJSON): ProjectRecord {
  return {
    ...project,
    timeline,
    styleId: timeline.meta.styleId,
    aspectRatio: timeline.meta.height > timeline.meta.width ? '9:16' : '16:9',
    updatedAt: new Date().toISOString(),
  };
}

/** A slider drag or a burst of typing becomes one undo step. */
let lastEdit = { key: '', at: 0 };

export const useStudioStore = create<StudioStore>((set, get) => ({
  booted: false,
  projects: [],
  activeProjectId: null,
  styles: [],
  assets: [],
  settings: null,
  queue: {
    jobs: [],
    activeJobId: null,
    watcherActive: false,
    queuePaused: false,
    automationMode: 'draft_only',
  },
  scriptDraft: '',

  past: [],
  future: [],

  currentFrame: 0,
  isPlaying: false,
  playbackRate: 1,
  showSafeZone: false,
  theme: 'dark',
  timelineZoom: 48,

  leftTab: 'media',
  leftCollapsed: false,
  rightTab: 'captions',
  mobileTab: 'clips',
  queueDrawerOpen: false,
  settingsOpen: false,
  selectedItem: null,

  job: IDLE_JOB,
  result: null,
  resultOpen: false,
  importing: 0,
  drive: { configured: false, connected: false },
  delivery: NOT_SENT,
  notice: null,
  autoRender: true,

  setInitialData: ({ projects, styles, assets, settings }) =>
    set((state) => ({
      booted: true,
      theme: readPref('88cut_theme') === 'light' ? 'light' : 'dark',
      autoRender: readPref('88cut_auto_render') !== '0',
      projects,
      styles,
      assets,
      settings,
      activeProjectId: state.activeProjectId ?? projects[0]?.id ?? null,
    })),

  setProjects: (projects) => {
    set({ projects });
    schedulePersistProjects(projects);
  },

  setActiveProjectId: (id) => {
    if (id === get().activeProjectId) return;
    set({
      activeProjectId: id,
      past: [],
      future: [],
      currentFrame: 0,
      isPlaying: false,
      selectedItem: null,
      scriptDraft: '',
    });
  },

  upsertProject: (project, resetHistory = false) => {
    let nextProjects: ProjectRecord[] = [];
    set((state) => {
      const exists = state.projects.some((p) => p.id === project.id);
      nextProjects = exists
        ? state.projects.map((p) => (p.id === project.id ? project : p))
        : [project, ...state.projects];
      return {
        projects: nextProjects,
        ...(resetHistory ? { past: [], future: [] } : {}),
      };
    });
    schedulePersistProjects(nextProjects);
  },

  patchProject: (id, patch) => {
    const current = get().projects.find((p) => p.id === id);
    if (!current) return;
    get().upsertProject({ ...current, ...patch(current), updatedAt: new Date().toISOString() });
  },

  deleteProject: (id) => {
    let nextProjects: ProjectRecord[] = [];
    set((state) => {
      nextProjects = state.projects.filter((p) => p.id !== id);
      return {
        projects: nextProjects,
        ...(state.activeProjectId === id
          ? {
              activeProjectId: nextProjects[0]?.id ?? null,
              past: [],
              future: [],
              currentFrame: 0,
              isPlaying: false,
              selectedItem: null,
            }
          : {}),
      };
    });
    schedulePersistProjects(nextProjects);
  },

  setStyles: (styles) => {
    set({ styles });
    saveStoredStyles(styles);
  },

  setAssets: (assets) => {
    set({ assets });
    saveStoredCustomAssets(assets);
  },

  setSettings: (settings) => {
    set({ settings });
    saveStoredSettings(settings);
  },

  setQueue: (queue) => set({ queue }),
  setScriptDraft: (scriptDraft) => set({ scriptDraft }),

  mutateTimeline: (updater, mergeKey = '') => {
    const state = get();
    const active = state.projects.find((p) => p.id === state.activeProjectId);
    if (!active || !active.timeline) return;

    const prevTimeline = active.timeline;
    const nextTimeline = updater(prevTimeline);
    const now = Date.now();
    const merge = mergeKey !== '' && lastEdit.key === mergeKey && now - lastEdit.at < 900 && state.past.length > 0;
    lastEdit = { key: mergeKey, at: now };

    const updatedProject: ProjectRecord = {
      ...active,
      timeline: nextTimeline,
      updatedAt: new Date().toISOString(),
    };

    const nextProjects = state.projects.map((p) => (p.id === active.id ? updatedProject : p));
    set({
      projects: nextProjects,
      past: merge ? state.past : [...state.past.slice(-39), prevTimeline],
      future: [],
    });

    schedulePersistProjects(nextProjects);
  },

  undo: () => {
    const state = get();
    const active = state.projects.find((p) => p.id === state.activeProjectId);
    if (!active || !active.timeline || state.past.length === 0) return;

    const previous = state.past[state.past.length - 1];
    const current = active.timeline;
    lastEdit = { key: '', at: 0 };

    const updatedProject = withTimeline(active, previous);
    const nextProjects = state.projects.map((p) => (p.id === active.id ? updatedProject : p));
    set({
      projects: nextProjects,
      past: state.past.slice(0, -1),
      future: [current, ...state.future.slice(0, 39)],
    });
    schedulePersistProjects(nextProjects);
  },

  redo: () => {
    const state = get();
    const active = state.projects.find((p) => p.id === state.activeProjectId);
    if (!active || !active.timeline || state.future.length === 0) return;

    const next = state.future[0];
    const current = active.timeline;
    lastEdit = { key: '', at: 0 };

    const updatedProject = withTimeline(active, next);
    const nextProjects = state.projects.map((p) => (p.id === active.id ? updatedProject : p));
    set({
      projects: nextProjects,
      past: [...state.past.slice(-39), current],
      future: state.future.slice(1),
    });
    schedulePersistProjects(nextProjects);
  },

  setCurrentFrame: (frame) => {
    const timeline = getActiveProject(get())?.timeline;
    const last = timeline ? getTimelineSpan(timeline).totalFrames - 1 : 0;
    set({ currentFrame: Math.max(0, Math.min(last, Math.round(frame) || 0)) });
  },
  setIsPlaying: (isPlaying) => set({ isPlaying }),
  setPlaybackRate: (playbackRate) => set({ playbackRate }),
  setShowSafeZone: (showSafeZone) => set({ showSafeZone }),
  toggleTheme: () =>
    set((state) => {
      const next = state.theme === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      savePref('88cut_theme', next);
      return { theme: next };
    }),
  setTimelineZoom: (z) => set({ timelineZoom: Math.max(18, Math.min(180, z)) }),
  setLeftTab: (leftTab) => set({ leftTab }),
  setLeftCollapsed: (leftCollapsed) => set({ leftCollapsed }),
  setRightTab: (rightTab) => set({ rightTab }),
  setMobileTab: (mobileTab) => set({ mobileTab }),
  setQueueDrawerOpen: (queueDrawerOpen) => set({ queueDrawerOpen }),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  setSelectedItem: (selectedItem) => set({ selectedItem }),
  setJob: (patch) => set((state) => ({ job: { ...state.job, ...patch } })),
  clearJob: () => set({ job: IDLE_JOB }),
  setResult: (result) => {
    const old = get().result;
    if (old && old !== result) {
      URL.revokeObjectURL(old.url);
      URL.revokeObjectURL(old.srtUrl);
    }
    set({ result, ...(old === result ? {} : { delivery: NOT_SENT }), ...(result ? {} : { resultOpen: false }) });
  },
  setResultOpen: (resultOpen) => set({ resultOpen }),
  setDrive: (drive) => set({ drive }),
  setDelivery: (delivery) => set({ delivery }),
  setImporting: (importing) => set({ importing }),
  notify: (kind, text) => set((state) => ({ notice: { id: (state.notice?.id ?? 0) + 1, kind, text } })),
  dismissNotice: () => set({ notice: null }),
  setAutoRender: (autoRender) => {
    set({ autoRender });
    savePref('88cut_auto_render', autoRender ? '1' : '0');
  },
}));

function applyTheme(theme: 'dark' | 'light') {
  const root = document.documentElement;
  root.classList.toggle('light', theme === 'light');
  root.classList.toggle('dark', theme === 'dark');
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', theme === 'light' ? '#F2F2F7' : '#000000');
}

export function getActiveProject(state: StudioStore): ProjectRecord | null {
  return state.projects.find((p) => p.id === state.activeProjectId) ?? null;
}

export function formatTimecode(frame: number, fps = 30): string {
  const safeFrame = Math.max(0, Math.floor(frame));
  const totalSec = safeFrame / fps;
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const remFrames = safeFrame % fps;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(remFrames).padStart(2, '0')}`;
}

export function updateAspectRatioDimensions(
  timeline: TimelineJSON,
  aspectRatio: AspectRatio,
): TimelineJSON {
  const isVertical = aspectRatio === '9:16';
  return {
    ...timeline,
    meta: {
      ...timeline.meta,
      width: isVertical ? 1080 : 1920,
      height: isVertical ? 1920 : 1080,
    },
  };
}
