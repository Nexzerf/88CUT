'use client';

import React, { useCallback, useRef, useState } from 'react';
import { Check, ChevronDown, Moon, Pencil, Plus, Settings, Sun, Trash2 } from 'lucide-react';
import { applyAspectRatio, applyStyle, createProject, deliver } from '@/lib/studio-actions';
import { getActiveProject, useStudioStore } from '@/store/studio-store';
import type { AspectRatio } from '@/types/timeline';
import { Popover } from './ui/Popover';
import { Segmented } from './ui/Segmented';
import { Select } from './ui/Select';

export const RATIO_OPTIONS: Array<{ value: AspectRatio; label: string }> = [
  { value: '9:16', label: '9:16' },
  { value: '16:9', label: '16:9' },
];

const ProjectMenu: React.FC = () => {
  const projects = useStudioStore((s) => s.projects);
  const activeId = useStudioStore((s) => s.activeProjectId);
  const setActive = useStudioStore((s) => s.setActiveProjectId);
  const patchProject = useStudioStore((s) => s.patchProject);
  const deleteProject = useStudioStore((s) => s.deleteProject);
  const active = projects.find((p) => p.id === activeId);

  const [open, setOpen] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const anchor = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    setRenaming(null);
    setConfirming(null);
  }, []);

  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`โปรเจกต์: ${active?.name ?? ''}`}
        onClick={() => (open ? close() : setOpen(true))}
        className="press flex h-9 min-w-0 items-center gap-1.5 rounded-full pl-3 pr-2.5 text-[14px] font-medium hover:bg-fill/20"
      >
        <span className="truncate">{active?.name ?? '\u00A0'}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-ink-secondary transition-transform duration-500 ease-spring ${open ? 'rotate-180' : ''}`}
          strokeWidth={2.4}
        />
      </button>
      <Popover open={open} onClose={close} anchorRef={anchor} minWidth={280}>
        {projects.map((p) => (
          <div key={p.id} className="group flex h-10 items-center gap-1 rounded-[9px] pr-1 hover:bg-fill/20 max-lg:h-12">
            {renaming === p.id ? (
              <input
                autoFocus
                defaultValue={p.name}
                aria-label="ชื่อโปรเจกต์"
                maxLength={60}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') e.currentTarget.blur();
                }}
                onBlur={(e) => {
                  const name = e.target.value.trim();
                  if (name && name !== p.name) patchProject(p.id, () => ({ name }));
                  setRenaming(null);
                }}
                className="field mx-1 h-8 flex-1 py-0"
              />
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setActive(p.id);
                    close();
                  }}
                  className="flex h-full min-w-0 flex-1 items-center gap-2 pl-2 text-left text-[13px] max-lg:text-[15px]"
                >
                  <Check
                    className={`h-3.5 w-3.5 shrink-0 text-accent-blue ${p.id === activeId ? '' : 'invisible'}`}
                    strokeWidth={2.8}
                  />
                  <span className="truncate">{p.name}</span>
                </button>
                {confirming === p.id ? (
                  <button
                    type="button"
                    onClick={() => {
                      deleteProject(p.id);
                      if (projects.length === 1) createProject();
                      close();
                    }}
                    className="press h-8 rounded-full bg-[#D92D20] px-3 text-[12px] font-semibold text-white"
                  >
                    ลบเลย
                  </button>
                ) : (
                  <>
                    <button type="button" aria-label={`เปลี่ยนชื่อ ${p.name}`} onClick={() => setRenaming(p.id)} className="btn-icon h-8 w-8">
                      <Pencil className="h-3.5 w-3.5" strokeWidth={2} />
                    </button>
                    <button type="button" aria-label={`ลบ ${p.name}`} onClick={() => setConfirming(p.id)} className="btn-icon h-8 w-8">
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={2} />
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        ))}
        <div className="mx-2 my-1.5 h-px bg-hairline" />
        <button
          type="button"
          onClick={() => {
            createProject();
            close();
          }}
          className="flex h-10 w-full items-center gap-2 rounded-[9px] pl-2 text-[13px] font-medium text-accent-blue hover:bg-fill/20 max-lg:h-12 max-lg:text-[15px]"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={2.8} /> โปรเจกต์ใหม่
        </button>
      </Popover>
    </>
  );
};

export const TopBar: React.FC<{ isMobile: boolean }> = ({ isMobile }) => {
  const project = useStudioStore(getActiveProject);
  const styles = useStudioStore((s) => s.styles);
  const theme = useStudioStore((s) => s.theme);
  const toggleTheme = useStudioStore((s) => s.toggleTheme);
  const setSettingsOpen = useStudioStore((s) => s.setSettingsOpen);
  const ready = useStudioStore((s) => s.result !== null && s.result.timeline === getActiveProject(s)?.timeline);

  return (
    <header className="glass pt-safe px-safe relative z-30 shrink-0 border-b border-hairline">
      <div className="flex h-[52px] items-center gap-2 px-3 lg:px-4">
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <span className="shrink-0 pl-1 text-[17px] font-bold tracking-[-0.03em]">
            88<span className="text-accent-blue">CUT</span>
          </span>
          <ProjectMenu />
        </div>

        {!isMobile ? (
          <div className="flex shrink-0 items-center gap-2">
            <Segmented
              value={project?.aspectRatio ?? '9:16'}
              options={RATIO_OPTIONS}
              onChange={applyAspectRatio}
              ariaLabel="สัดส่วนภาพ"
              className="w-[132px]"
            />
            <Select
              value={project?.styleId ?? ''}
              options={styles.map((s) => ({ value: s.id, label: s.name }))}
              onChange={applyStyle}
              ariaLabel="สไตล์การตัด"
              size="sm"
              className="w-[172px]"
            />
          </div>
        ) : null}

        <div className="flex flex-1 shrink-0 items-center justify-end gap-1">
          {!isMobile ? (
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'เปลี่ยนเป็นโหมดสว่าง' : 'เปลี่ยนเป็นโหมดมืด'}
              className="btn-icon h-9 w-9"
            >
              {theme === 'dark' ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
            </button>
          ) : null}
          <button type="button" onClick={() => setSettingsOpen(true)} aria-label="ตั้งค่า" className="btn-icon h-9 w-9 max-lg:h-11 max-lg:w-11">
            <Settings className="h-[18px] w-[18px] max-lg:h-5 max-lg:w-5" />
          </button>
          {/* On a phone with nothing cut yet, the big button below is the only next step. */}
          {!isMobile || project?.timeline ? (
            <button
              type="button"
              onClick={() => void deliver()}
              disabled={!project?.timeline}
              className="btn-primary ml-1 h-9 w-[92px] shrink-0 text-[14px]"
            >
              {ready ? 'ส่งงาน' : 'เรนเดอร์'}
            </button>
          ) : null}
        </div>
      </div>
    </header>
  );
};
