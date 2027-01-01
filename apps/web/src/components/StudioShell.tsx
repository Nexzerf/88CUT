'use client';

import React, { useCallback, useEffect } from 'react';
import { ensureVaultFontsLoaded } from '@/lib/fonts';
import {
  getActiveProject,
  useStudioStore,
  type LastRenderOutput,
  type QueueState,
  type StyleWithMeta,
  type VaultAssetWithUrl,
} from '@/store/studio-store';
import type { AppSettings, ProjectRecord } from '@/types/timeline';
import { BottomTimeline } from './BottomTimeline';
import { CenterStage } from './CenterStage';
import { LeftPanel } from './LeftPanel';
import { QueueDrawer } from './QueueDrawer';
import { RightInspector } from './RightInspector';
import { SettingsModal } from './SettingsModal';
import { TopBar } from './TopBar';

async function consumeSsePost(
  url: string,
  body: Record<string, unknown>,
  handlers: {
    onProgress?: (data: { stage: string; progress: number; detail?: string }) => void;
    onComplete?: (data: Record<string, unknown>) => void;
    onError?: (message: string) => void;
  },
): Promise<void> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok || !res.body) {
    handlers.onError?.(`Request failed (${res.status})`);
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const chunks = buffer.split('\n\n');
    buffer = chunks.pop() ?? '';

    for (const chunk of chunks) {
      let eventName = 'message';
      let dataStr = '';
      for (const line of chunk.split('\n')) {
        if (line.startsWith('event:')) eventName = line.slice(6).trim();
        else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
      }
      if (!dataStr) continue;
      try {
        const parsed = JSON.parse(dataStr) as Record<string, unknown>;
        if (eventName === 'progress') {
          handlers.onProgress?.({
            stage: String(parsed.stage ?? ''),
            progress: Number(parsed.progress ?? 0),
            detail: parsed.detail ? String(parsed.detail) : undefined,
          });
        } else if (eventName === 'complete') {
          handlers.onComplete?.(parsed);
        } else if (eventName === 'error') {
          handlers.onError?.(String(parsed.error ?? 'Operation failed'));
        }
      } catch {
        // ignore malformed SSE chunk
      }
    }
  }
}

export const StudioShell: React.FC = () => {
  const setInitialData = useStudioStore((s) => s.setInitialData);
  const upsertProject = useStudioStore((s) => s.upsertProject);
  const setActiveProjectId = useStudioStore((s) => s.setActiveProjectId);
  const setQueue = useStudioStore((s) => s.setQueue);
  const setAutoEditStatus = useStudioStore((s) => s.setAutoEditStatus);
  const setRenderStatus = useStudioStore((s) => s.setRenderStatus);
  const setLastRenderOutput = useStudioStore((s) => s.setLastRenderOutput);

  const createProject = useCallback(async () => {
    const res = await fetch('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: `Untitled Cut ${new Date().toISOString().slice(5, 10)}` }),
    });
    if (res.ok) {
      const data = (await res.json()) as { project: ProjectRecord };
      upsertProject(data.project, true);
      setActiveProjectId(data.project.id);
    }
  }, [setActiveProjectId, upsertProject]);

  // Bootstrap projects, styles, assets, settings & ensure at least 1 active project exists
  useEffect(() => {
    let active = true;
    async function bootstrap() {
      const [projRes, styleRes, assetRes, settingsRes] = await Promise.all([
        fetch('/api/projects'),
        fetch('/api/styles'),
        fetch('/api/assets'),
        fetch('/api/settings'),
      ]);
      if (!active) return;

      const projData = (await projRes.json()) as { projects: ProjectRecord[] };
      const styleData = (await styleRes.json()) as { styles: StyleWithMeta[] };
      const assetData = (await assetRes.json()) as { assets: VaultAssetWithUrl[] };
      const settingsData = (await settingsRes.json()) as { settings: AppSettings };

      let projects = projData.projects ?? [];
      if (projects.length === 0) {
        const created = await fetch('/api/projects', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Studio Project 01' }),
        });
        if (created.ok) {
          const cData = (await created.json()) as { project: ProjectRecord };
          projects = [cData.project];
        }
      }

      setInitialData({
        projects,
        styles: styleData.styles ?? [],
        assets: assetData.assets ?? [],
        settings: settingsData.settings,
      });

      await ensureVaultFontsLoaded(assetData.assets ?? []);
    }
    void bootstrap();
    return () => {
      active = false;
    };
  }, [setInitialData]);

  // Subscribe to live Batch Queue SSE stream (/api/queue/stream)
  useEffect(() => {
    const es = new EventSource('/api/queue/stream');
    es.addEventListener('snapshot', (ev) => {
      try {
        const snap = JSON.parse((ev as MessageEvent<string>).data) as QueueState;
        setQueue(snap);
      } catch {
        // ignore
      }
    });
    return () => es.close();
  }, [setQueue]);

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
    const project = getActiveProject(useStudioStore.getState());
    if (!project) return;

    setAutoEditStatus({ running: true, stage: 'Starting Auto-Edit', progress: 4, error: null });
    setLastRenderOutput(null);

    try {
      await consumeSsePost(`/api/projects/${project.id}/auto-edit`, {}, {
        onProgress: (evt) => {
          setAutoEditStatus({
            running: true,
            stage: evt.stage,
            progress: evt.progress,
            detail: evt.detail,
            error: null,
          });
        },
        onComplete: (data) => {
          if (data.project) {
            upsertProject(data.project as ProjectRecord, true);
          }
          setAutoEditStatus({ running: false, stage: 'Ready', progress: 100, error: null });
        },
        onError: (msg) => {
          setAutoEditStatus({ running: false, stage: 'Failed', progress: 0, error: msg });
        },
      });
    } catch (err) {
      setAutoEditStatus({
        running: false,
        stage: 'Failed',
        progress: 0,
        error: err instanceof Error ? err.message : 'Auto-edit failed',
      });
    }
  }, [setAutoEditStatus, setLastRenderOutput, upsertProject]);

  const handleStartRender = useCallback(async () => {
    const state = useStudioStore.getState();
    const project = getActiveProject(state);
    if (!project) return;

    setRenderStatus({ running: true, stage: 'Preparing Export', progress: 3, error: null });
    setLastRenderOutput(null);

    try {
      await consumeSsePost(
        `/api/projects/${project.id}/render`,
        { uploadToDrive: state.settings?.driveAutoUpload ?? false },
        {
          onProgress: (evt) => {
            setRenderStatus({
              running: true,
              stage: evt.stage,
              progress: evt.progress,
              detail: evt.detail,
              error: null,
            });
          },
          onComplete: (data) => {
            setRenderStatus({ running: false, stage: 'Completed', progress: 100, error: null });
            setLastRenderOutput({
              mp4Url: String(data.mp4Url ?? ''),
              srtUrl: String(data.srtUrl ?? ''),
              driveUrl: data.driveUrl ? String(data.driveUrl) : null,
              fileName: String(data.fileName ?? 'export.mp4'),
            } satisfies LastRenderOutput);
          },
          onError: (msg) => {
            setRenderStatus({ running: false, stage: 'Failed', progress: 0, error: msg });
          },
        },
      );
    } catch (err) {
      setRenderStatus({
        running: false,
        stage: 'Failed',
        progress: 0,
        error: err instanceof Error ? err.message : 'Render failed',
      });
    }
  }, [setLastRenderOutput, setRenderStatus]);

  return (
    <div className="h-screen w-screen flex flex-col bg-canvas text-ink-primary overflow-hidden">
      <TopBar
        onCreateProject={() => void createProject()}
        onStartRender={() => void handleStartRender()}
      />

      {/* 3-Pane Studio Workspace */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <LeftPanel onRunAutoEdit={() => void handleRunAutoEdit()} />
        <CenterStage />
        <RightInspector />
      </div>

      {/* Multi-Track Beat-Grid Timeline */}
      <BottomTimeline />

      {/* Overlays & Sheets */}
      <QueueDrawer />
      <SettingsModal />
    </div>
  );
};
