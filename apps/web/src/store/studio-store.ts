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
  videoBlob?: Blob;
  mimeType?: string;
}

export type MobileStudioTab = 'clips' | 'timeline' | 'director' | 'stickers' | 'audio';

interface StudioStore {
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
  previewLut: boolean;
  theme: 'dark' | 'light';
  timelineZoom: number; // pixels per second

  // Workspace panels & drawers
  leftTab: 'media' | 'styles' | 'vault';
  leftCollapsed: boolean;
  rightTab: 'captions' | 'director' | 'stickers' | 'sfx';
  mobileTab: MobileStudioTab;
  queueDrawerOpen: boolean;
  settingsOpen: boolean;
  selectedItem: SelectedTimelineItem | null;

  // Active operation states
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
  deleteProject: (id: string) => void;
  setStyles: (styles: StyleWithMeta[]) => void;
  setAssets: (assets: VaultAssetWithUrl[]) => void;
  setSettings: (settings: AppSettings) => void;
  setQueue: (queue: QueueState) => void;
  setScriptDraft: (text: string) => void;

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
  setRightTab: (tab: 'captions' | 'director' | 'stickers' | 'sfx') => void;
  setMobileTab: (tab: MobileStudioTab) => void;
  setQueueDrawerOpen: (v: boolean) => void;
  setSettingsOpen: (v: boolean) => void;
  setSelectedItem: (item: SelectedTimelineItem | null) => void;
  setAutoEditStatus: (status: PipelineProgressState) => void;
  setRenderStatus: (status: PipelineProgressState) => void;
  setLastRenderOutput: (out: LastRenderOutput | null) => void;
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;

function schedulePersistProjects(projects: ProjectRecord[]) {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    saveStoredProjects(projects);
  }, 250);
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
  scriptDraft: '',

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
  rightTab: 'director',
  mobileTab: 'clips',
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

  setProjects: (projects) => {
    set({ projects });
    schedulePersistProjects(projects);
  },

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

  deleteProject: (id) => {
    let nextProjects: ProjectRecord[] = [];
    set((state) => {
      nextProjects = state.projects.filter((p) => p.id !== id);
      return {
        projects: nextProjects,
        activeProjectId:
          state.activeProjectId === id ? (nextProjects[0]?.id ?? null) : state.activeProjectId,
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

    const nextProjects = state.projects.map((p) => (p.id === active.id ? updatedProject : p));
    set({
      projects: nextProjects,
      past: [...state.past.slice(-39), prevTimeline],
      future: [],
    });

    schedulePersistProjects(nextProjects);
  },

  undo: () => {
    const state = get();
    const active = state.projects.find((p) => p.id === state.activeProjectId);
    if (!active || !active.timeline || state.past.length === 0) return;

    const previous = state.past[state.past.length - 1];
    const current = structuredClone(active.timeline);

    const updatedProject: ProjectRecord = { ...active, timeline: previous };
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
    const current = structuredClone(active.timeline);

    const updatedProject: ProjectRecord = { ...active, timeline: next };
    const nextProjects = state.projects.map((p) => (p.id === active.id ? updatedProject : p));
    set({
      projects: nextProjects,
      past: [...state.past.slice(-39), current],
      future: state.future.slice(1),
    });
    schedulePersistProjects(nextProjects);
  },

  setCurrentFrame: (frame) => set({ currentFrame: Math.max(0, Math.round(frame)) }),
  setIsPlaying: (isPlaying) => set({ isPlaying }),
  setPlaybackRate: (playbackRate) => set({ playbackRate }),
  setShowSafeZone: (showSafeZone) => set({ showSafeZone }),
  setPreviewLut: (previewLut) => set({ previewLut }),
  toggleTheme: () =>
    set((state) => {
      const next = state.theme === 'dark' ? 'light' : 'dark';
      if (typeof document !== 'undefined') {
        document.documentElement.classList.toggle('light', next === 'light');
      }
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
  setAutoEditStatus: (autoEditStatus) => set({ autoEditStatus }),
  setRenderStatus: (renderStatus) => set({ renderStatus }),
  setLastRenderOutput: (lastRenderOutput) => set({ lastRenderOutput }),
}));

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
