'use client';

import React, { useCallback, useEffect } from 'react';
import { Film, Layers, SlidersHorizontal, Smile, Volume2 } from 'lucide-react';
import { ensureVaultFontsLoaded } from '@/lib/fonts';
import { runWebAutoEditPipeline } from '@/lib/web-auto-editor';
import { exportTimelineInBrowser } from '@/lib/web-exporter';
import {
  createClientProject,
  getStyleOrDefault,
  loadStoredCustomAssets,
  loadStoredProjects,
  loadStoredSettings,
  loadStoredStyles,
  saveStoredProjects,
} from '@/lib/web-storage';
import { getActiveProject, useStudioStore, type MobileStudioTab } from '@/store/studio-store';
import { BottomTimeline } from './BottomTimeline';
import { CenterStage } from './CenterStage';
import { LeftPanel } from './LeftPanel';
import { RightInspector } from './RightInspector';
import { SettingsModal } from './SettingsModal';
import { TopBar } from './TopBar';

const MOBILE_TABS: Array<{
  id: MobileStudioTab;
  label: string;
  Icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  { id: 'clips', label: 'Clips', Icon: Film },
  { id: 'timeline', label: 'Timeline', Icon: SlidersHorizontal },
  { id: 'director', label: 'Director', Icon: Layers },
  { id: 'stickers', label: 'Stickers', Icon: Smile },
  { id: 'audio', label: 'SFX & Sub', Icon: Volume2 },
];

export const StudioShell: React.FC = () => {
  const setInitialData = useStudioStore((s) => s.setInitialData);
  const upsertProject = useStudioStore((s) => s.upsertProject);
  const setActiveProjectId = useStudioStore((s) => s.setActiveProjectId);
  const setAutoEditStatus = useStudioStore((s) => s.setAutoEditStatus);
  const setRenderStatus = useStudioStore((s) => s.setRenderStatus);
  const setLastRenderOutput = useStudioStore((s) => s.setLastRenderOutput);
  const setCurrentFrame = useStudioStore((s) => s.setCurrentFrame);
  const mobileTab = useStudioStore((s) => s.mobileTab);
  const setMobileTab = useStudioStore((s) => s.setMobileTab);
  const activeProject = useStudioStore(getActiveProject);

  const createProject = useCallback(() => {
    const count = useStudioStore.getState().projects.length + 1;
    const proj = createClientProject(`CAMT Cut ${String(count).padStart(2, '0')}`);
    upsertProject(proj, true);
    setActiveProjectId(proj.id);
    setMobileTab('clips');
  }, [setActiveProjectId, setMobileTab, upsertProject]);

  // Bootstrap projects, styles, built-in SFX/BGM assets, and settings entirely client-side (zero Vercel 500/EROFS!)
  useEffect(() => {
    let active = true;
    async function bootstrap() {
      const [storedProjects, styles, assets] = await Promise.all([
        loadStoredProjects(),
        Promise.resolve(loadStoredStyles()),
        loadStoredCustomAssets(),
      ]);
      const settings = loadStoredSettings();
      if (!active) return;

      let projects = storedProjects;
      if (projects.length === 0) {
        const initial = createClientProject('CAMT Cut 01');
        projects = [initial];
        saveStoredProjects(projects);
      }

      setInitialData({
        projects,
        styles,
        assets,
        settings,
      });

      await ensureVaultFontsLoaded(assets);
    }
    void bootstrap();
    return () => {
      active = false;
    };
  }, [setInitialData]);

  // Global Pro NLE Keyboard Shortcuts: Space, J/K/L, Left/Right, Cmd/Ctrl+Z, Cmd/Ctrl+Shift+Z
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const state = useStudioStore.getState();

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) state.redo();
        else state.undo();
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        state.setPlaybackRate(1);
        state.setIsPlaying(!state.isPlaying);
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        state.setIsPlaying(false);
        state.setCurrentFrame(Math.max(0, state.currentFrame - 1));
        return;
      }

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        state.setIsPlaying(false);
        state.setCurrentFrame(state.currentFrame + 1);
        return;
      }

      const lower = e.key.toLowerCase();
      if (lower === 'k') {
        e.preventDefault();
        state.setIsPlaying(false);
        state.setPlaybackRate(1);
      } else if (lower === 'l') {
        e.preventDefault();
        const nextRate = state.isPlaying && state.playbackRate === 1 ? 2 : 1;
        state.setPlaybackRate(nextRate);
        state.setIsPlaying(true);
      } else if (lower === 'j') {
        e.preventDefault();
        state.setIsPlaying(false);
        state.setCurrentFrame(Math.max(0, state.currentFrame - 15));
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleRunAutoEdit = useCallback(async () => {
    const state = useStudioStore.getState();
    const project = getActiveProject(state);
    if (!project) return;
    if (project.media.length === 0) {
      setAutoEditStatus({
        running: false,
        stage: 'Add Clips First',
        progress: 0,
        error: 'กรุณาเพิ่มคลิปวิดีโออย่างน้อย 1 คลิปในแถบ Clips ก่อนกด Auto-Edit',
      });
      return;
    }

    const style = getStyleOrDefault(state.styles, project.styleId);
    setAutoEditStatus({ running: true, stage: 'Starting Auto-Edit', progress: 5, error: null });
    setLastRenderOutput(null);

    try {
      const result = await runWebAutoEditPipeline({
        project,
        style,
        assets: state.assets,
        settings: state.settings ?? loadStoredSettings(),
        scriptText: state.scriptDraft,
        onProgress: (evt) => {
          setAutoEditStatus({
            running: true,
            stage: evt.stage,
            progress: evt.progress,
            detail: evt.detail,
            error: null,
          });
        },
      });

      upsertProject(result.project, true);
      setCurrentFrame(0);
      setAutoEditStatus({ running: false, stage: 'Ready', progress: 100, error: null });
    } catch (err) {
      setAutoEditStatus({
        running: false,
        stage: 'Failed',
        progress: 0,
        error: err instanceof Error ? err.message : 'Auto-Edit failed',
      });
    }
  }, [setAutoEditStatus, setCurrentFrame, setLastRenderOutput, upsertProject]);

  const handleStartRender = useCallback(async () => {
    const state = useStudioStore.getState();
    const project = getActiveProject(state);
    if (!project || !project.timeline || project.timeline.aRollClips.length === 0) {
      setRenderStatus({
        running: false,
        stage: 'No Timeline',
        progress: 0,
        error: 'กรุณากด "Auto-Edit พร้อมส่ง" ก่อน Export วิดีโอครับ',
      });
      return;
    }

    state.setIsPlaying(false);
    setRenderStatus({ running: true, stage: 'Preparing Export', progress: 4, error: null });
    setLastRenderOutput(null);

    try {
      const out = await exportTimelineInBrowser({
        timeline: project.timeline,
        projectName: project.name,
        onProgress: (evt) => {
          setRenderStatus({
            running: true,
            stage: evt.stage,
            progress: evt.progress,
            detail: evt.detail,
            error: null,
          });
        },
      });

      setLastRenderOutput({
        mp4Url: out.videoUrl,
        srtUrl: out.srtUrl,
        driveUrl: null,
        fileName: out.videoFileName,
        videoBlob: out.videoBlob,
        mimeType: out.mimeType,
      });
      setRenderStatus({ running: false, stage: 'Done', progress: 100, error: null });
    } catch (err) {
      setRenderStatus({
        running: false,
        stage: 'Failed',
        progress: 0,
        error: err instanceof Error ? err.message : 'Export failed',
      });
    }
  }, [setLastRenderOutput, setRenderStatus]);

  const clipCount = activeProject?.media.length ?? 0;

  return (
    <div className="h-[100dvh] w-screen overflow-hidden bg-canvas text-ink-primary flex flex-col">
      <TopBar onCreateProject={createProject} onStartRender={() => void handleStartRender()} />

      {/* Desktop 3-Pane macOS Sequoia Studio Layout */}
      <div className="hidden lg:flex flex-1 min-h-0 flex-col overflow-hidden">
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <LeftPanel onRunAutoEdit={() => void handleRunAutoEdit()} />
          <CenterStage />
          <RightInspector />
        </div>
        <BottomTimeline />
      </div>

      {/* Mobile & Tablet Apple iOS Vertical Pro Editor */}
      <div className="flex lg:hidden flex-1 min-h-0 flex-col overflow-hidden">
        {/* Live Preview Stage */}
        <CenterStage mobileMode />

        {/* Active Mobile Tool Sheet */}
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-panel border-t border-hairline">
          {mobileTab === 'clips' ? (
            <LeftPanel mobileMode onRunAutoEdit={() => void handleRunAutoEdit()} />
          ) : null}
          {mobileTab === 'timeline' ? <BottomTimeline embedded /> : null}
          {mobileTab === 'director' ? (
            <RightInspector mobileMode forcedTab="director" />
          ) : null}
          {mobileTab === 'stickers' ? (
            <RightInspector mobileMode forcedTab="stickers" />
          ) : null}
          {mobileTab === 'audio' ? <RightInspector mobileMode forcedTab="audio" /> : null}
        </div>

        {/* Apple iOS Translucent Bottom Tab Bar */}
        <nav
          aria-label="Mobile Studio Navigation"
          className="shrink-0 apple-glass border-t border-hairline pb-safe grid grid-cols-5 px-1 pt-1"
        >
          {MOBILE_TABS.map(({ id, label, Icon }) => {
            const active = mobileTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setMobileTab(id)}
                className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl transition-colors ${
                  active ? 'text-accent-blue' : 'text-ink-muted active:text-ink-primary'
                }`}
              >
                <span className="relative">
                  <Icon className="w-[18px] h-[18px]" strokeWidth={active ? 2 : 1.6} />
                  {id === 'clips' && clipCount > 0 ? (
                    <span className="absolute -top-1 -right-2.5 min-w-[14px] h-[14px] px-1 rounded-full bg-accent-blue text-white text-[9px] font-semibold flex items-center justify-center tabular-nums">
                      {clipCount}
                    </span>
                  ) : null}
                </span>
                <span className="text-[10px] font-medium leading-tight tracking-[-0.01em]">
                  {label}
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Settings Modal */}
      <SettingsModal />
    </div>
  );
};
