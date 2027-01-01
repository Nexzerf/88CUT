'use client';

import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  Download,
  Link2,
  Moon,
  Plus,
  Settings,
  Sun,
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
  const theme = useStudioStore((s) => s.theme);
  const renderStatus = useStudioStore((s) => s.renderStatus);

  const setActiveProjectId = useStudioStore((s) => s.setActiveProjectId);
  const upsertProject = useStudioStore((s) => s.upsertProject);
  const setSettingsOpen = useStudioStore((s) => s.setSettingsOpen);
  const toggleTheme = useStudioStore((s) => s.toggleTheme);

  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    setDraftName(activeProject?.name ?? '');
  }, [activeProject?.id, activeProject?.name]);

  function commitProjectName() {
    setEditingName(false);
    const trimmed = draftName.trim();
    if (!activeProject || !trimmed || trimmed === activeProject.name) return;
    upsertProject({ ...activeProject, name: trimmed, updatedAt: new Date().toISOString() });
  }

  function handleAspectRatioChange(ratio: AspectRatio) {
    if (!activeProject || activeProject.aspectRatio === ratio) return;
    const nextTimeline = activeProject.timeline
      ? updateAspectRatioDimensions(activeProject.timeline, ratio)
      : null;
    upsertProject({
      ...activeProject,
      aspectRatio: ratio,
      timeline: nextTimeline,
      updatedAt: new Date().toISOString(),
    });
  }

  function handleStyleChange(styleId: string) {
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
            outroCard: activeProject.timeline.outroCard
              ? { ...activeProject.timeline.outroCard, enabled: chosen.outroEnabled }
              : {
                  enabled: chosen.outroEnabled,
                  durationFrames: 45,
                  imageSrc: '/brand/camt-logo.png',
                },
          }
        : activeProject.timeline;

    upsertProject({
      ...activeProject,
      styleId,
      timeline: nextTimeline,
      updatedAt: new Date().toISOString(),
    });
  }

  async function handleCopyShareLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // ignore
    }
  }

  return (
    <header className="h-12 shrink-0 bg-panel border-b border-hairline px-3 flex items-center justify-between gap-3 select-none">
      {/* Left: 88CUT Wordmark + Project Switcher */}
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

        <div className="relative flex items-center gap-1.5 min-w-0">
          {editingName ? (
            <input
              autoFocus
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              onBlur={commitProjectName}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitProjectName();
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
              title="คลิกสลับโปรเจกต์ · ดับเบิลคลิกเพื่อเปลี่ยนชื่อ"
              className="h-7 px-2 rounded hover:bg-hover flex items-center gap-1.5 text-[13px] font-medium text-ink-primary max-w-[200px] transition-colors"
            >
              <span className="truncate">{activeProject?.name ?? 'CAMT Cut 01'}</span>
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
              <div className="fixed inset-0 z-30" onClick={() => setProjectMenuOpen(false)} />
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

      {/* Center: Aspect Ratio & Style Selector */}
      <div className="hidden lg:flex items-center gap-2">
        <div className="flex items-center rounded-md bg-elevated border border-hairline p-0.5">
          {(['9:16', '16:9'] as const).map((ratio) => (
            <button
              key={ratio}
              type="button"
              onClick={() => handleAspectRatioChange(ratio)}
              className={`px-2 py-0.5 rounded text-[11px] font-medium tabular-nums transition-colors ${
                (activeProject?.aspectRatio ?? '9:16') === ratio
                  ? 'bg-hover text-ink-primary'
                  : 'text-ink-secondary hover:text-ink-primary'
              }`}
            >
              {ratio}
            </button>
          ))}
        </div>

        <select
          value={activeProject?.styleId ?? styles[0]?.id ?? ''}
          onChange={(e) => handleStyleChange(e.target.value)}
          className="h-7 px-2.5 rounded-md bg-elevated border border-hairline text-[11px] font-medium text-ink-primary outline-none focus:border-accent-blue max-w-[210px]"
        >
          {styles.map((st) => (
            <option key={st.id} value={st.id}>
              {st.name}
            </option>
          ))}
        </select>
      </div>

      {/* Right: Share Link, Theme, Settings, Export Video */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => void handleCopyShareLink()}
          title="คัดลอกลิงก์เว็บส่งให้เพื่อนใช้งาน"
          className="h-7 px-2.5 rounded-md bg-elevated hover:bg-hover border border-hairline text-[11px] font-medium text-ink-secondary hover:text-ink-primary flex items-center gap-1.5 transition-colors"
        >
          {copiedLink ? (
            <>
              <Check className="w-3.5 h-3.5 text-accent-green" strokeWidth={1.75} />
              <span className="text-accent-green">Copied</span>
            </>
          ) : (
            <>
              <Link2 className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span className="hidden sm:inline">Share Web</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={toggleTheme}
          title="Toggle Dark / Light Theme"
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
          title="Settings (Gemini Free API Key & Thai Fillers)"
          className="h-7 w-7 rounded-md hover:bg-hover flex items-center justify-center text-ink-secondary hover:text-ink-primary transition-colors"
        >
          <Settings className="w-3.5 h-3.5" strokeWidth={1.5} />
        </button>

        <button
          type="button"
          onClick={onStartRender}
          disabled={renderStatus.running || !activeProject?.timeline}
          className="h-7 px-3 rounded-md bg-accent-blue hover:bg-accent-blue/90 disabled:opacity-45 text-white text-[12px] font-medium flex items-center gap-1.5 transition-colors"
        >
          <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
          <span className="tabular-nums">
            {renderStatus.running ? `Exporting ${renderStatus.progress}%` : 'Export Video'}
          </span>
        </button>
      </div>
    </header>
  );
};
