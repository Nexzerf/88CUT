'use client';

import React, { useEffect, useState } from 'react';
import { Check, KeyRound, X } from 'lucide-react';
import { useStudioStore } from '@/store/studio-store';
import type { AppSettings } from '@/types/timeline';

export const SettingsModal: React.FC = () => {
  const open = useStudioStore((s) => s.settingsOpen);
  const settings = useStudioStore((s) => s.settings);
  const setOpen = useStudioStore((s) => s.setSettingsOpen);
  const setSettings = useStudioStore((s) => s.setSettings);

  const [draft, setDraft] = useState<AppSettings | null>(null);
  const [fillersText, setFillersText] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (open && settings) {
      setDraft({ ...settings });
      setFillersText(settings.thaiFillers.join(', '));
      setSavedNotice(false);
    }
  }, [open, settings]);

  if (!open || !draft) return null;

  function handleSave() {
    if (!draft) return;
    const thaiFillers = fillersText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    setSettings({
      ...draft,
      thaiFillers,
    });
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1800);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 select-none">
      <div className="w-full max-w-lg rounded-xl bg-panel border border-hairline shadow-2xl overflow-hidden flex flex-col">
        <div className="h-11 px-4 border-b border-hairline flex items-center justify-between">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-ink-primary">
            <KeyRound className="w-4 h-4 text-accent-blue" strokeWidth={1.5} />
            <span>88CUT Web Settings</span>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="p-1 rounded hover:bg-hover text-ink-secondary hover:text-ink-primary"
          >
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        <div className="p-4 space-y-4 text-[12px]">
          {/* Gemini Free Tier Key */}
          <div className="space-y-1.5">
            <label className="block font-medium text-ink-primary">
              Gemini API Key (Free Tier — สำหรับถอดเสียงซับไทยอัตโนมัติ)
            </label>
            <input
              type="password"
              value={draft.geminiApiKey}
              onChange={(e) => setDraft({ ...draft, geminiApiKey: e.target.value })}
              placeholder="AIza... (ไม่ใส่ก็ใช้งานได้ฟรีด้วยโหมด Smart Director + สคริปต์)"
              className="w-full h-8 px-2.5 rounded-md bg-elevated border border-hairline text-ink-primary outline-none focus:border-accent-blue"
            />
            <p className="text-[11px] text-ink-muted">
              คีย์จะถูกเก็บไว้ในเบราว์เซอร์ของคุณเท่านั้น (รับฟรีได้ที่ Google AI Studio)
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block font-medium text-ink-primary">AI Director Mode</label>
              <select
                value={draft.aiProviderMode}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    aiProviderMode: e.target.value as AppSettings['aiProviderMode'],
                  })
                }
                className="w-full h-8 px-2 rounded-md bg-elevated border border-hairline text-ink-primary outline-none"
              >
                <option value="hybrid-free">Hybrid Free (Gemini + Local)</option>
                <option value="offline">Instant Local Only</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="block font-medium text-ink-primary">Gemini Model</label>
              <input
                value={draft.geminiModel}
                onChange={(e) => setDraft({ ...draft, geminiModel: e.target.value })}
                className="w-full h-8 px-2.5 rounded-md bg-elevated border border-hairline text-ink-primary outline-none"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="block font-medium text-ink-primary">
              คำฟุ่มเฟือยภาษาไทย (Thai Fillers — คั่นด้วยคอมม่า)
            </label>
            <input
              value={fillersText}
              onChange={(e) => setFillersText(e.target.value)}
              className="w-full h-8 px-2.5 rounded-md bg-elevated border border-hairline text-ink-primary outline-none focus:border-accent-blue"
            />
          </div>
        </div>

        <div className="h-12 px-4 border-t border-hairline flex items-center justify-between bg-elevated/40">
          <div className="text-[11px] text-accent-green flex items-center gap-1">
            {savedNotice ? (
              <>
                <Check className="w-3.5 h-3.5" strokeWidth={1.75} /> บันทึกแล้ว
              </>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="h-8 px-3 rounded-md bg-elevated hover:bg-hover border border-hairline text-[12px] text-ink-secondary"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="h-8 px-4 rounded-md bg-accent-blue hover:bg-accent-blue/90 text-white text-[12px] font-medium"
            >
              Save Settings
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
