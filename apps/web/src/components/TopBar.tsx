'use client';

import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  Cpu,
  Download,
  Link2,
  Moon,
  Plus,
  Settings,
  Sun,
} from 'lucide-react';
import { THAI_ASR_MODELS } from '@/lib/thai-asr-browser';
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

  const activeAsrInfo =
    THAI_ASR_MODELS.find((m) => m.id === settings?.asrEngine) ?? THAI_ASR_MODELS[0];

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
    <header className="h-[48px] lg:h-[52px] shrink-0 apple-glass border-b border-hairline px-2.5 lg:px-4 flex items-center justify-between gap-2 lg:gap-4 select-none z-20 pt-safe">
      {/* Left: Apple-grade 88CUT Wordmark + Project Picker */}
      <div className="flex items-center gap-2 lg:gap-3.5 min-w-0">
        <div className="flex items-center gap-0.5 pr-2 lg:pr-3.5 border-r border-hairline shrink-0">
          <span className="text-[15px] lg:text-[16px] font-bold tracking-[-0.03em] tabular-nums text-ink-primary">
            88
          </span>
          <span className="text-[12px] lg:text-[13px] font-semibold uppercase tracking-[0.09em] text-ink-secondary">
            CUT
          </span>
          <span className="ml-0.5 inline-block h-[6px] w-[6px] rounded-full bg-accent-blue" />
        </div>

        <div className="relative flex items-center gap-0.5 lg:gap-1 min-w-0">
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
              className="h-7 lg:h-8 w-36 lg:w-52 px-2 rounded-lg bg-elevated border border-accent-blue text-[12px] lg:text-[13px] font-medium text-ink-primary outline-none"
            />
          ) : (
            <button
              type="button"
              onDoubleClick={() => setEditingName(true)}
              onClick={() => setProjectMenuOpen((o) => !o)}
              title="คลิกสลับโปรเจกต์ · ดับเบิลคลิกเพื่อเปลี่ยนชื่อ"
              className="h-7 lg:h-8 px-2 rounded-lg hover:bg-hover/80 flex items-center gap-1 text-[12px] lg:text-[13px] font-medium text-ink-primary max-w-[120px] sm:max-w-[180px] lg:max-w-[210px] transition-colors"
            >
              <span className="truncate">{activeProject?.name ?? 'CAMT Cut 01'}</span>
              <ChevronDown className="w-3.5 h-3.5 text-ink-muted shrink-0" strokeWidth={1.75} />
            </button>
          )}

          <button
            type="button"
            onClick={onCreateProject}
            title="New Project"
            className="hidden sm:flex h-8 w-8 rounded-lg hover:bg-hover/80 items-center justify-center text-ink-secondary hover:text-ink-primary transition-colors"
          >
            <Plus className="w-4 h-4" strokeWidth={1.6} />
          </button>

          {projectMenuOpen ? (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setProjectMenuOpen(false)} />
              <div className="absolute left-0 top-9 lg:top-10 z-40 w-64 rounded-xl apple-glass border border-hairline shadow-[0_18px_48px_rgba(0,0,0,0.55)] py-1.5">
                <div className="px-3 py-1.5 text-[11px] font-medium text-ink-muted flex items-center justify-between">
                  <span>Projects</span>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setProjectMenuOpen(false);
                        onCreateProject();
                      }}
                      className="text-accent-blue hover:underline font-medium"
                    >
                      + New
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProjectMenuOpen(false);
                        setEditingName(true);
                      }}
                      className="text-accent-blue hover:underline font-medium"
                    >
                      Rename
                    </button>
                  </div>
                </div>
                <div className="max-h-60 overflow-y-auto px-1">
                  {projects.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setActiveProjectId(p.id);
                        setProjectMenuOpen(false);
                      }}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg text-[12px] flex items-center justify-between transition-colors ${
                        p.id === activeProject?.id
                          ? 'bg-accent-blue text-white font-medium'
                          : 'text-ink-primary hover:bg-hover/80'
                      }`}
                    >
                      <span className="truncate">{p.name}</span>
                      <span
                        className={`text-[11px] tabular-nums ml-2 ${
                          p.id === activeProject?.id ? 'text-white/80' : 'text-ink-muted'
                        }`}
                      >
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

      {/* Center: macOS Unified Controls (Desktop) */}
      <div className="hidden lg:flex items-center gap-2.5">
        <div className="apple-segmented flex items-center">
          {(['9:16', '16:9'] as const).map((ratio) => (
            <button
              key={ratio}
              type="button"
              onClick={() => handleAspectRatioChange(ratio)}
              className={`px-2.5 py-1 rounded-[7px] text-[11px] font-medium tabular-nums transition-all ${
                (activeProject?.aspectRatio ?? '9:16') === ratio
                  ? 'apple-segmented-active'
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
          className="h-8 px-3 rounded-lg apple-btn-secondary text-[12px] font-medium outline-none focus:border-accent-blue max-w-[205px] cursor-pointer"
        >
          {styles.map((st) => (
            <option key={st.id} value={st.id}>
              {st.name}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          title="Open-Source Thai ASR จาก VISAI Leaderboard (ฟรี 100%)"
          className="h-8 px-3 rounded-full apple-btn-secondary text-[11px] font-medium flex items-center gap-1.5 text-ink-secondary hover:text-ink-primary"
        >
          <Cpu className="w-3.5 h-3.5 text-accent-green" strokeWidth={1.6} />
          <span className="truncate max-w-[165px]">
            {activeAsrInfo.id === 'openthaigpt-2.1' ? 'OpenThai2.1 · #1 VISAI' : 'Whisper Fast ONNX'}
          </span>
        </button>
      </div>

      {/* Right: Mobile Aspect Pill + Share · Theme · Settings · Export */}
      <div className="flex items-center gap-1 lg:gap-2 shrink-0">
        {/* Quick 9:16 / 16:9 tap pill on mobile */}
        <button
          type="button"
          onClick={() =>
            handleAspectRatioChange((activeProject?.aspectRatio ?? '9:16') === '9:16' ? '16:9' : '9:16')
          }
          className="lg:hidden h-7 px-2 rounded-lg apple-btn-secondary text-[10px] font-semibold tabular-nums text-ink-secondary"
          title="Switch 9:16 / 16:9"
        >
          {activeProject?.aspectRatio ?? '9:16'}
        </button>

        <button
          type="button"
          onClick={() => void handleCopyShareLink()}
          title="คัดลอกลิงก์เว็บส่งให้เพื่อนใช้งาน"
          className="hidden sm:flex h-8 px-3 rounded-lg apple-btn-secondary text-[12px] font-medium items-center gap-1.5 text-ink-secondary hover:text-ink-primary"
        >
          {copiedLink ? (
            <>
              <Check className="w-3.5 h-3.5 text-accent-green" strokeWidth={1.8} />
              <span className="text-accent-green">Copied</span>
            </>
          ) : (
            <>
              <Link2 className="w-3.5 h-3.5" strokeWidth={1.6} />
              <span className="hidden md:inline">Share</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={toggleTheme}
          title="Switch Dark / Light Appearance"
          className="hidden sm:flex h-8 w-8 rounded-lg hover:bg-hover/80 items-center justify-center text-ink-secondary hover:text-ink-primary transition-colors"
        >
          {theme === 'dark' ? (
            <Sun className="w-4 h-4" strokeWidth={1.6} />
          ) : (
            <Moon className="w-4 h-4" strokeWidth={1.6} />
          )}
        </button>

        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          title="Open-Source ASR & Studio Settings"
          className="h-7 w-7 lg:h-8 lg:w-8 rounded-lg hover:bg-hover/80 flex items-center justify-center text-ink-secondary hover:text-ink-primary transition-colors"
        >
          <Settings className="w-4 h-4" strokeWidth={1.6} />
        </button>

        <button
          type="button"
          onClick={onStartRender}
          disabled={renderStatus.running || !activeProject?.timeline}
          className="h-7 lg:h-8 px-2.5 lg:px-3.5 rounded-lg apple-btn-primary disabled:opacity-40 text-[11px] lg:text-[12px] font-semibold flex items-center gap-1.5"
        >
          <Download className="w-3.5 h-3.5" strokeWidth={1.8} />
          <span className="tabular-nums">
            {renderStatus.running ? `${renderStatus.progress}%` : 'Export'}
          </span>
        </button>
      </div>
    </header>
  );
};
