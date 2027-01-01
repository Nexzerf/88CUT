'use client';

import React, { useEffect, useState } from 'react';
import { Captions, Film, Rows3, Wand2 } from 'lucide-react';
import { ensureVaultFontsLoaded } from '@/lib/fonts';
import { addClips } from '@/lib/studio-actions';
import { driveSession } from '@/lib/drive-upload';
import { probeGpu } from '@/lib/thai-asr-browser';
import {
  createClientProject,
  loadStoredCustomAssets,
  loadStoredProjects,
  loadStoredSettings,
  loadStoredStyles,
} from '@/lib/web-storage';
import { getActiveProject, useStudioStore, type MobileStudioTab } from '@/store/studio-store';
import { BottomTimeline } from './BottomTimeline';
import { CenterStage } from './CenterStage';
import { ClipsPanel } from './ClipsPanel';
import { CaptionsPane, Inspector } from './Inspector';
import { ProcessSheet, ResultSheet } from './JobSheets';
import { LeftPanel } from './LeftPanel';
import { SettingsModal } from './SettingsModal';
import { Toast } from './Toast';
import { TopBar } from './TopBar';
import { useMediaQuery } from './ui/hooks';

const MOBILE_TABS: Array<{ id: MobileStudioTab; label: string; Icon: typeof Film }> = [
  { id: 'clips', label: 'คลิป', Icon: Film },
  { id: 'captions', label: 'ซับ', Icon: Captions },
  { id: 'edit', label: 'แต่ง', Icon: Wand2 },
  { id: 'timeline', label: 'ไทม์ไลน์', Icon: Rows3 },
];

function useBootstrap() {
  useEffect(() => {
    let live = true;
    void probeGpu();
    void driveSession().then((d) => live && useStudioStore.getState().setDrive(d));
    void (async () => {
      const [stored, assets] = await Promise.all([loadStoredProjects(), loadStoredCustomAssets()]);
      if (!live) return;
      useStudioStore.getState().setInitialData({
        projects: stored.length > 0 ? stored : [createClientProject('คลิปที่ 1')],
        styles: loadStoredStyles(),
        assets,
        settings: loadStoredSettings(),
      });
      await ensureVaultFontsLoaded(assets);
    })();
    return () => {
      live = false;
    };
  }, []);
}

/** Uses physical key positions, so shortcuts also work on the Thai keyboard layout. */
function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useStudioStore.getState();
      const el = e.target as HTMLElement | null;
      if (el?.closest('input, textarea, [contenteditable="true"], [role="listbox"]')) return;
      if (s.settingsOpen || s.resultOpen || s.job.status !== 'idle' || e.altKey) return;
      if (!getActiveProject(s)?.timeline) return;

      if (e.metaKey || e.ctrlKey) {
        if (e.code === 'KeyZ') {
          e.preventDefault();
          if (e.shiftKey) s.redo();
          else s.undo();
        } else if (e.code === 'KeyY') {
          e.preventDefault();
          s.redo();
        }
        return;
      }
      // Space and arrows belong to the control that has focus.
      const onControl = !!el?.closest('button, a, [role="radiogroup"]');
      switch (e.code) {
        case 'Space':
          if (onControl) return;
          s.setPlaybackRate(1);
          s.setIsPlaying(!s.isPlaying);
          break;
        case 'ArrowLeft':
        case 'ArrowRight':
          if (el?.closest('[role="radiogroup"]')) return;
          s.setIsPlaying(false);
          s.setCurrentFrame(s.currentFrame + (e.code === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1));
          break;
        case 'KeyK':
          s.setIsPlaying(false);
          s.setPlaybackRate(1);
          break;
        case 'KeyL':
          s.setPlaybackRate(s.isPlaying && s.playbackRate === 1 ? 2 : 1);
          s.setIsPlaying(true);
          break;
        case 'KeyJ':
          s.setIsPlaying(false);
          s.setCurrentFrame(s.currentFrame - 15);
          break;
        default:
          return;
      }
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/** The whole window accepts files; a missed drop must never navigate away from the work. */
const DropZone: React.FC = () => {
  const [over, setOver] = useState(false);
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files');
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth++;
      setOver(true);
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setOver(false);
    };
    const hover = (e: DragEvent) => hasFiles(e) && e.preventDefault();
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setOver(false);
      void addClips(e.dataTransfer!.files);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', hover);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', hover);
      window.removeEventListener('drop', drop);
    };
  }, []);
  return over ? (
    <div data-state="open" className="anim-fade pointer-events-none fixed inset-0 z-[70] bg-black/50 p-4 backdrop-blur-sm">
      <div className="flex h-full items-center justify-center rounded-[28px] border-[3px] border-dashed border-white/70 text-[24px] font-semibold text-white">
        วางเพื่อเพิ่มคลิป
      </div>
    </div>
  ) : null;
};

const MobileTabs: React.FC<{ tab: MobileStudioTab }> = ({ tab }) => {
  const setTab = useStudioStore((s) => s.setMobileTab);
  const index = MOBILE_TABS.findIndex((t) => t.id === tab);
  return (
    <nav aria-label="เมนูหลัก" className="glass pb-safe px-safe relative z-20 shrink-0 border-t border-hairline">
      <div className="relative grid grid-cols-4">
        <span
          aria-hidden
          className="absolute inset-y-1 left-0 w-1/4 px-2.5 transition-transform duration-500 ease-spring"
          style={{ transform: `translateX(${index * 100}%)` }}
        >
          <span className="block h-full rounded-[16px] bg-fill/18" />
        </span>
        {MOBILE_TABS.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            aria-current={tab === id ? 'page' : undefined}
            onClick={() => setTab(id)}
            className={`press relative flex h-[56px] flex-col items-center justify-center gap-1 ${
              tab === id ? 'text-accent-blue' : 'text-ink-secondary'
            }`}
          >
            <Icon className="h-[21px] w-[21px]" strokeWidth={2} />
            <span className="text-[11px] font-medium leading-none">{label}</span>
          </button>
        ))}
      </div>
    </nav>
  );
};

export const StudioShell: React.FC = () => {
  useBootstrap();
  useShortcuts();
  const wide = useMediaQuery('(min-width: 1024px)');
  const booted = useStudioStore((s) => s.booted);
  const mobileTab = useStudioStore((s) => s.mobileTab);
  const hasTimeline = useStudioStore((s) => !!getActiveProject(s)?.timeline);

  const cutting = useStudioStore((s) => s.job.status === 'running');
  // The phone switches to the editing layout as the job starts, behind its sheet, not when it ends.
  const editing = hasTimeline || cutting;

  // Nothing is drawn in a guessed layout: the real one fades in once it is known.
  if (wide === null || !booted) return <div className="h-[100dvh] bg-canvas" />;

  return (
    <div data-state="open" className="anim-fade flex h-[100dvh] w-full flex-col overflow-hidden">
      <TopBar isMobile={!wide} />
      {wide ? (
        <>
          <div className="flex min-h-0 flex-1">
            <LeftPanel />
            <CenterStage isMobile={false} />
            <Inspector isMobile={false} />
          </div>
          <BottomTimeline isMobile={false} />
        </>
      ) : (
        <>
          {editing ? <CenterStage isMobile /> : null}
          <main className={`px-safe flex min-h-0 flex-1 flex-col bg-panel ${editing ? 'rounded-t-[22px]' : ''}`}>
            {!hasTimeline || mobileTab === 'clips' ? (
              <ClipsPanel isMobile />
            ) : mobileTab === 'captions' ? (
              <CaptionsPane />
            ) : mobileTab === 'edit' ? (
              <Inspector isMobile />
            ) : (
              <BottomTimeline isMobile />
            )}
          </main>
          {/* Before the first cut there is nothing to edit, so the tabs stay out of the way. */}
          {editing ? <MobileTabs tab={mobileTab} /> : null}
        </>
      )}
      <ProcessSheet />
      <ResultSheet />
      <SettingsModal />
      <DropZone />
      <Toast />
    </div>
  );
};
