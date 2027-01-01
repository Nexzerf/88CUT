'use client';

import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  Layers,
  Moon,
  Plus,
  ScanFace,
  Settings,
  Sun,
  Upload,
  WifiOff,
  Cpu,
} from 'lucide-react';
import {
  getActiveProject,
  updateAspectRatioDimensions,
  useStudioStore,
} from '@/store/studio-store';
import type { AspectRatio } from '@/types/timeline';

interface TopBarProps {
  onCreateProject: () => void;
  onStartRender: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({ onCreateProject, onStartRender }) => {
  const projects = useStudioStore((s) => s.projects);
  const activeProject = useStudioStore(getActiveProject);
  const styles = useStudioStore((s) => s.styles);
  const settings = useStudioStore((s) => s.settings);
  const queue = useStudioStore((s) => s.queue);
  const theme = useStudioStore((s) => s.theme);
  const renderStatus = useStudioStore((s) => s.renderStatus);

  const setActiveProjectId = useStudioStore((s) => s.setActiveProjectId);
  const upsertProject = useStudioStore((s) => s.upsertProject);
  const setSettings = useStudioStore((s) => s.setSettings);
  const setQueueDrawerOpen = useStudioStore((s) => s.setQueueDrawerOpen);
  const setSettingsOpen = useStudioStore((s) => s.setSettingsOpen);
  const toggleTheme = useStudioStore((s) => s.toggleTheme);

  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);

  useEffect(() => {
    setDraftName(activeProject?.name ?? '');
  }, [activeProject?.id, activeProject?.name]);

  const activeQueueCount = queue.jobs.filter((j) =>
    ['queued', 'processing', 'rendering', 'uploading', 'awaiting_review'].includes(j.status),
  ).length;
  const isQueueProcessing = queue.jobs.some((j) =>
    ['processing', 'rendering', 'uploading'].includes(j.status),
  );

  const currentStyle = styles.find((st) => st.id === activeProject?.styleId) ?? styles[0];
  const autoReframeEnabled = currentStyle?.cameraMotion.enableFaceReframe ?? true;

  async function commitProjectName() {
    setEditingName(false);
    const trimmed = draftName.trim();
    if (!activeProject || !trimmed || trimmed === activeProject.name) return;
    const res = await fetch(`/api/projects/${activeProject.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: trimmed }),
    });
    if (res.ok) {
      const data = (await res.json()) as { project: typeof activeProject };
      upsertProject(data.project);
    }
  }

  async function handleAspectRatioChange(ratio: AspectRatio) {
    if (!activeProject || activeProject.aspectRatio === ratio) return;
    const nextTimeline = activeProject.timeline
      ? updateAspectRatioDimensions(activeProject.timeline, ratio)
      : null;
    const res = await fetch(`/api/projects/${activeProject.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ aspectRatio: ratio, timeline: nextTimeline }),
    });
    if (res.ok) {
      const data = (await res.json()) as { project: typeof activeProject };
      upsertProject(data.project);
    }
  }

  async function handleStyleChange(styleId: string) {
    if (!activeProject) return;
    const chosen = styles.find((s) => s.id === styleId);
    const nextTimeline =
      activeProject.timeline && chosen
        ? {
            ...activeProject.timeline,
            meta: {
              ...activeProject.timeline.meta,
              styleId: chosen.id,
              captionStyle: chosen.captionStyle,
            },
          }
        : activeProject.timeline;

    const res = await fetch(`/api/projects/${activeProject.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ styleId, timeline: nextTimeline }),
    });
    if (res.ok) {
      const data = (await res.json()) as { project: typeof activeProject };
      upsertProject(data.project);
    }
  }

  async function toggleAutoReframe() {
    if (!currentStyle) return;
    const nextVal = !currentStyle.cameraMotion.enableFaceReframe;
    const res = await fetch(`/api/styles/${currentStyle.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cameraMotion: { ...currentStyle.cameraMotion, enableFaceReframe: nextVal },
      }),
    });
    if (res.ok) {
      const stylesRes = await fetch('/api/styles');
      if (stylesRes.ok) {
        const d = (await stylesRes.json()) as { styles: typeof styles };
        useStudioStore.getState().setStyles(d.styles);
      }
    }
  }

  async function toggleAiProvider() {
    if (!settings) return;
    const nextMode = settings.aiProviderMode === 'offline' ? 'hybrid-free' : 'offline';
    const res = await fetch('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ aiProviderMode: nextMode }),
    });
    if (res.ok) {
      const data = (await res.json()) as { settings: typeof settings };
      setSettings(data.settings);
    }
  }

  return (
    <header className="h-12 shrink-0 bg-panel border-b border-hairline px-3 flex items-center justify-between gap-3 select-none">
      {/* Left: 88CUT Wordmark + Project Selector / Inline Name */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-1 pr-2 border-r border-hairline">
          <span className="text-[15px] font-bold tracking-tight tabular-nums text-ink-primary">
            88
          </span>
          <span className="text-[13px] font-medium uppercase tracking-[0.08em] text-ink-secondary">
            CUT
          </span>
          <span className="ml-0.5 inline-block h-1.5 w-1.5 rounded-full bg-accent-blue" />
        </div>

        {/* Project Switcher & Inline Editable Name */}
        <div className="relative flex items-center gap-1.5 min-w-0">
          {editingName ? (
            <input
              autoFocus
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              onBlur={() => void commitProjectName()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void commitProjectName();
                if (e.key === 'Escape') {
                  setDraftName(activeProject?.name ?? '');
                  setEditingName(false);
                }
              }}
              className="h-7 w-48 px-2 rounded bg-elevated border border-accent-blue text-[13px] font-medium text-ink-primary outline-none"
            />
          ) : (
            <button
              type="button"
              onDoubleClick={() => setEditingName(true)}
              onClick={() => setProjectMenuOpen((o) => !o)}
              title="Click to switch project · Double-click to rename"
              className="h-7 px-2 rounded hover:bg-hover flex items-center gap-1.5 text-[13px] font-medium text-ink-primary max-w-[200px] transition-colors"
            >
              <span className="truncate">{activeProject?.name ?? 'No Project'}</span>
              <ChevronDown className="w-3.5 h-3.5 text-ink-secondary shrink-0" strokeWidth={1.5} />
            </button>
          )}

          <button
            type="button"
            onClick={onCreateProject}
            title="New Project"
            className="h-7 w-7 rounded hover:bg-hover flex items-center justify-center text-ink-secondary hover:text-ink-primary transition-colors"
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>

          {projectMenuOpen ? (
            <>
              <div
                className="fixed inset-0 z-30"
                onClick={() => setProjectMenuOpen(false)}
              />
              <div className="absolute left-0 top-9 z-40 w-64 rounded-lg bg-elevated border border-hairline shadow-2xl py-1">
                <div className="px-2.5 py-1 text-[11px] font-medium text-ink-muted uppercase tracking-wider flex items-center justify-between">
                  <span>Projects</span>
                  <button
                    type="button"
                    onClick={() => {
                      setProjectMenuOpen(false);
                      setEditingName(true);
                    }}
                    className="text-accent-blue hover:underline normal-case tracking-normal"
                  >
                    Rename
                  </button>
                </div>
                <div className="max-h-60 overflow-y-auto">
                  {projects.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setActiveProjectId(p.id);
                        setProjectMenuOpen(false);
                      }}
                      className={`w-full text-left px-2.5 py-1.5 text-[12px] flex items-center justify-between hover:bg-hover ${
                        p.id === activeProject?.id ? 'text-accent-blue font-medium' : 'text-ink-primary'
                      }`}
                    >
                      <span className="truncate">{p.name}</span>
                      <span className="text-[11px] text-ink-muted tabular-nums ml-2">
                        {p.aspectRatio}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </>
          ) : null}
        </div>
      </div>

      {/* Center: Aspect Ratio + Auto-Reframe + Style Profile Pill */}
      <div className="flex items-center gap-2">
        <div className="flex items-center rounded-md bg-elevated border border-hairline p-0.5">
          {(['9:16', '16:9'] as AspectRatio[]).map((ratio) => {
            const active = activeProject?.aspectRatio === ratio;
            return (
              <button
                key={ratio}
                type="button"
                onClick={() => void handleAspectRatioChange(ratio)}
                className={`px-2 py-0.5 text-[11px] font-medium tabular-nums rounded transition-colors ${
                  active
                    ? 'bg-hover text-ink-primary'
                    : 'text-ink-secondary hover:text-ink-primary'
                }`}
              >
                {ratio}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => void toggleAutoReframe()}
          title="Auto Face-Track Reframe (MediaPipe)"
          className={`h-7 px-2 rounded-md border text-[11px] font-medium flex items-center gap-1.5 transition-colors ${
            autoReframeEnabled
              ? 'bg-accent-blue/15 border-accent-blue/40 text-accent-blue'
              : 'bg-elevated border-hairline text-ink-secondary hover:text-ink-primary'
          }`}
        >
          <ScanFace className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span className="hidden lg:inline">Face-Track</span>
        </button>

        {/* Style Profile Selector */}
        <div className="relative flex items-center">
          <select
            aria-label="Style Profile"
            value={activeProject?.styleId ?? ''}
            onChange={(e) => void handleStyleChange(e.target.value)}
            className="h-7 pl-2.5 pr-7 rounded-md bg-elevated border border-hairline text-[12px] text-ink-primary outline-none hover:bg-hover transition-colors appearance-none cursor-pointer max-w-[170px]"
          >
            {styles.map((s) => (
              <option key={s.id} value={s.id} className="bg-panel text-ink-primary">
                {s.name}
              </option>
            ))}
          </select>
          <ChevronDown
            className="w-3 h-3 text-ink-secondary pointer-events-none absolute right-2"
            strokeWidth={1.5}
          />
        </div>
      </div>

      {/* Right: AI Provider Pill, Queue Pill, Theme, Settings, Primary Render CTA */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => void toggleAiProvider()}
          title="Toggle AI Director mode: Offline Only vs Hybrid Free (Gemini -> Ollama -> Deterministic)"
          className="h-7 px-2.5 rounded-md bg-elevated border border-hairline hover:bg-hover text-[11px] font-medium text-ink-secondary hover:text-ink-primary flex items-center gap-1.5 transition-colors"
        >
          {settings?.aiProviderMode === 'offline' ? (
            <>
              <WifiOff className="w-3.5 h-3.5 text-ink-secondary" strokeWidth={1.5} />
              <span>Offline</span>
            </>
          ) : (
            <>
              <Cpu className="w-3.5 h-3.5 text-accent-blue" strokeWidth={1.5} />
              <span>Hybrid Free</span>
            </>
          )}
        </button>

        {/* Compact Queue Pill */}
        <button
          type="button"
          onClick={() => setQueueDrawerOpen(true)}
          className="h-7 px-2.5 rounded-md bg-elevated border border-hairline hover:bg-hover text-[12px] font-medium text-ink-primary flex items-center gap-1.5 transition-colors"
        >
          <span
            className={`h-2 w-2 rounded-full ${
              isQueueProcessing
                ? 'bg-accent-blue animate-queue-pulse'
                : queue.watcherActive
                  ? 'bg-accent-green'
                  : 'bg-ink-muted'
            }`}
          />
          <Layers className="w-3.5 h-3.5 text-ink-secondary" strokeWidth={1.5} />
          <span className="tabular-nums">Queue · {activeQueueCount}</span>
        </button>

        <button
          type="button"
          onClick={toggleTheme}
          title="Toggle Light / Dark Studio"
          className="h-7 w-7 rounded-md hover:bg-hover flex items-center justify-center text-ink-secondary hover:text-ink-primary transition-colors"
        >
          {theme === 'dark' ? (
            <Sun className="w-3.5 h-3.5" strokeWidth={1.5} />
          ) : (
            <Moon className="w-3.5 h-3.5" strokeWidth={1.5} />
          )}
        </button>

        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          title="Studio Settings"
          className="h-7 w-7 rounded-md hover:bg-hover flex items-center justify-center text-ink-secondary hover:text-ink-primary transition-colors"
        >
          <Settings className="w-4 h-4" strokeWidth={1.5} />
        </button>

        <button
          type="button"
          onClick={onStartRender}
          disabled={
            renderStatus.running ||
            !activeProject?.timeline ||
            activeProject.timeline.aRollClips.length === 0
          }
          className="h-7 px-3 rounded-md bg-accent-blue text-white text-[12px] font-medium hover:bg-accent-blue/90 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5 transition-colors"
        >
          <Upload className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span className="tabular-nums">
            {renderStatus.running ? `Rendering ${renderStatus.progress}%` : 'Render & Upload'}
          </span>
        </button>
      </div>
    </header>
  );
};
