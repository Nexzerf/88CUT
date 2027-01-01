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

export interface VaultAssetWithUrl extends AssetItem {
  url: string;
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
  kind: 'broll' | 'sfx' | 'caption';
  id: string;
}

export interface PipelineProgressState {
  running: boolean;
  stage: string;
  progress: number;
  detail?: string;
  error?: string | null;
}

export interface LastRenderOutput {
  mp4Url: string;
  srtUrl: string;
  driveUrl: string | null;
  fileName: string;
}

interface StudioStore {
  // Core domain state
  projects: ProjectRecord[];
  activeProjectId: string | null;
  styles: StyleWithMeta[];
  assets: VaultAssetWithUrl[];
  settings: AppSettings | null;
  queue: QueueState;

  // Timeline undo/redo stacks (per active project)
  past: TimelineJSON[];
  future: TimelineJSON[];

  // Playback & Stage controls
  currentFrame: number;
  isPlaying: boolean;
  playbackRate: number;
  showSafeZone: boolean;
  previewLut: boolean;
  theme: 'dark' | 'light';
  timelineZoom: number; // pixels per second

  // Workspace panels & drawers
  leftTab: 'media' | 'styles' | 'vault';
  leftCollapsed: boolean;
  rightTab: 'captions' | 'director';
  queueDrawerOpen: boolean;
  settingsOpen: boolean;
  selectedItem: SelectedTimelineItem | null;

  // Active SSE operation states
  autoEditStatus: PipelineProgressState;
  renderStatus: PipelineProgressState;
  lastRenderOutput: LastRenderOutput | null;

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
  setStyles: (styles: StyleWithMeta[]) => void;
  setAssets: (assets: VaultAssetWithUrl[]) => void;
  setSettings: (settings: AppSettings) => void;
  setQueue: (queue: QueueState) => void;

  // Timeline mutation with Undo/Redo + auto-persist hook
  mutateTimeline: (updater: (tl: TimelineJSON) => TimelineJSON) => void;
  undo: () => void;
  redo: () => void;

  // Playback & UI setters
  setCurrentFrame: (frame: number) => void;
  setIsPlaying: (playing: boolean) => void;
  setPlaybackRate: (rate: number) => void;
  setShowSafeZone: (v: boolean) => void;
  setPreviewLut: (v: boolean) => void;
  toggleTheme: () => void;
  setTimelineZoom: (z: number) => void;
  setLeftTab: (tab: 'media' | 'styles' | 'vault') => void;
  setLeftCollapsed: (v: boolean) => void;
  setRightTab: (tab: 'captions' | 'director') => void;
  setQueueDrawerOpen: (v: boolean) => void;
  setSettingsOpen: (v: boolean) => void;
  setSelectedItem: (item: SelectedTimelineItem | null) => void;
  setAutoEditStatus: (status: PipelineProgressState) => void;
  setRenderStatus: (status: PipelineProgressState) => void;
  setLastRenderOutput: (out: LastRenderOutput | null) => void;
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;

function schedulePersistTimeline(projectId: string, timeline: TimelineJSON) {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    void fetch(`/api/projects/${projectId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ timeline }),
    }).catch((err) => console.warn('[88CUT] Timeline autosave failed:', err));
  }, 400);
}

export const useStudioStore = create<StudioStore>((set, get) => ({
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

  past: [],
  future: [],

  currentFrame: 0,
  isPlaying: false,
  playbackRate: 1,
  showSafeZone: false,
  previewLut: true,
  theme: 'dark',
  timelineZoom: 48,

  leftTab: 'media',
  leftCollapsed: false,
  rightTab: 'captions',
  queueDrawerOpen: false,
  settingsOpen: false,
  selectedItem: null,

  autoEditStatus: { running: false, stage: '', progress: 0, error: null },
  renderStatus: { running: false, stage: '', progress: 0, error: null },
  lastRenderOutput: null,

  setInitialData: ({ projects, styles, assets, settings }) =>
    set((state) => ({
      projects,
      styles,
      assets,
      settings,
      activeProjectId: state.activeProjectId ?? projects[0]?.id ?? null,
    })),

  setProjects: (projects) => set({ projects }),

  setActiveProjectId: (id) =>
    set({
      activeProjectId: id,
      past: [],
      future: [],
      currentFrame: 0,
      isPlaying: false,
      selectedItem: null,
      lastRenderOutput: null,
    }),

  upsertProject: (project, resetHistory = false) =>
    set((state) => {
      const exists = state.projects.some((p) => p.id === project.id);
      const projects = exists
        ? state.projects.map((p) => (p.id === project.id ? project : p))
        : [project, ...state.projects];
      return {
        projects,
        ...(resetHistory ? { past: [], future: [] } : {}),
      };
    }),

  setStyles: (styles) => set({ styles }),
  setAssets: (assets) => set({ assets }),
  setSettings: (settings) => set({ settings }),
  setQueue: (queue) => set({ queue }),

  mutateTimeline: (updater) => {
    const state = get();
    const active = state.projects.find((p) => p.id === state.activeProjectId);
    if (!active || !active.timeline) return;

    const prevTimeline = structuredClone(active.timeline);
    const nextTimeline = updater(structuredClone(active.timeline));

    const updatedProject: ProjectRecord = {
      ...active,
      timeline: nextTimeline,
      updatedAt: new Date().toISOString(),
    };

    set({
      projects: state.projects.map((p) => (p.id === active.id ? updatedProject : p)),
      past: [...state.past.slice(-39), prevTimeline],
      future: [],
    });

    schedulePersistTimeline(active.id, nextTimeline);
  },

  undo: () => {
    const state = get();
    const active = state.projects.find((p) => p.id === state.activeProjectId);
    if (!active || !active.timeline || state.past.length === 0) return;

    const previous = state.past[state.past.length - 1];
    const current = structuredClone(active.timeline);

    const updatedProject: ProjectRecord = { ...active, timeline: previous };
    set({
      projects: state.projects.map((p) => (p.id === active.id ? updatedProject : p)),
      past: state.past.slice(0, -1),
      future: [current, ...state.future.slice(0, 39)],
    });
    schedulePersistTimeline(active.id, previous);
  },

  redo: () => {
    const state = get();
    const active = state.projects.find((p) => p.id === state.activeProjectId);
    if (!active || !active.timeline || state.future.length === 0) return;

    const next = state.future[0];
    const current = structuredClone(active.timeline);

    const updatedProject: ProjectRecord = { ...active, timeline: next };
    set({
      projects: state.projects.map((p) => (p.id === active.id ? updatedProject : p)),
      past: [...state.past.slice(-39), current],
      future: state.future.slice(1),
    });
    schedulePersistTimeline(active.id, next);
  },

  setCurrentFrame: (currentFrame) => set({ currentFrame: Math.max(0, Math.round(currentFrame)) }),
  setIsPlaying: (isPlaying) => set({ isPlaying }),
  setPlaybackRate: (playbackRate) => set({ playbackRate }),
  setShowSafeZone: (showSafeZone) => set({ showSafeZone }),
  setPreviewLut: (previewLut) => set({ previewLut }),
  toggleTheme: () =>
    set((state) => {
      const next = state.theme === 'dark' ? 'light' : 'dark';
      if (typeof document !== 'undefined') {
        document.documentElement.classList.remove('dark', 'light');
        document.documentElement.classList.add(next);
      }
      return { theme: next };
    }),
  setTimelineZoom: (timelineZoom) => set({ timelineZoom: Math.max(16, Math.min(180, timelineZoom)) }),
  setLeftTab: (leftTab) => set({ leftTab }),
  setLeftCollapsed: (leftCollapsed) => set({ leftCollapsed }),
  setRightTab: (rightTab) => set({ rightTab }),
  setQueueDrawerOpen: (queueDrawerOpen) => set({ queueDrawerOpen }),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  setSelectedItem: (selectedItem) => set({ selectedItem }),
  setAutoEditStatus: (autoEditStatus) => set({ autoEditStatus }),
  setRenderStatus: (renderStatus) => set({ renderStatus }),
  setLastRenderOutput: (lastRenderOutput) => set({ lastRenderOutput }),
}));

export function formatTimecode(frame: number, fps = 30): string {
  const safeFrames = Math.max(0, Math.round(frame));
  const totalSec = safeFrames / fps;
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const remFrames = safeFrames % fps;
  const p2 = (n: number) => String(n).padStart(2, '0');
  return `${p2(mins)}:${p2(secs)}.${p2(remFrames)}`;
}

export function getActiveProject(state: StudioStore): ProjectRecord | null {
  return state.projects.find((p) => p.id === state.activeProjectId) ?? null;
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
