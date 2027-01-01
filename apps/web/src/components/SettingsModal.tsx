'use client';

import React, { useEffect, useState } from 'react';
import { Check, Cpu, Download, ExternalLink, X } from 'lucide-react';
import {
  getLoadedAsrState,
  loadOpenSourceThaiAsr,
  THAI_ASR_MODELS,
  type OpenSourceThaiAsrModelId,
} from '@/lib/thai-asr-browser';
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

  const [preloading, setPreloading] = useState(false);
  const [preloadProgress, setPreloadProgress] = useState(0);
  const [preloadMsg, setPreloadMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open && settings) {
      setDraft({ ...settings });
      setFillersText(settings.thaiFillers.join(', '));
      setSavedNotice(false);
    }
  }, [open, settings]);

  if (!open || !draft) return null;

  const selectedAsr: OpenSourceThaiAsrModelId =
    draft.asrEngine === 'whisper-th-fast' ? 'whisper-th-fast' : 'openthaigpt-2.1';
  const loadedState = getLoadedAsrState();

  function handleSave() {
    if (!draft) return;
    const thaiFillers = fillersText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    setSettings({
      ...draft,
      asrEngine: selectedAsr,
      aiProviderMode: 'offline',
      thaiFillers,
    });
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1800);
  }

  async function handlePreloadModel() {
    setPreloading(true);
    setPreloadProgress(5);
    setPreloadMsg('กำลังเชื่อมต่อ Hugging Face...');
    try {
      await loadOpenSourceThaiAsr(selectedAsr, (evt) => {
        setPreloadProgress(evt.progress);
        setPreloadMsg(evt.detail || evt.stage);
      });
      setPreloadProgress(100);
      setPreloadMsg('พร้อมใช้งานแล้ว (แคชไว้ในเบราว์เซอร์เรียบร้อย)');
    } catch (err) {
      setPreloadMsg(err instanceof Error ? err.message : 'ดาวน์โหลดไม่สำเร็จ');
    } finally {
      setPreloading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-4 select-none">
      <div className="w-full max-w-xl rounded-2xl apple-glass border border-hairline shadow-[0_24px_80px_rgba(0,0,0,0.65)] overflow-hidden flex flex-col">
        {/* macOS Sheet Titlebar */}
        <div className="h-12 px-5 border-b border-hairline flex items-center justify-between">
          <div className="flex items-center gap-2 text-[14px] font-semibold text-ink-primary">
            <Cpu className="w-4 h-4 text-accent-green" strokeWidth={1.7} />
            <span>Open-Source Thai ASR &amp; Studio Settings</span>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="h-7 w-7 rounded-full hover:bg-hover flex items-center justify-center text-ink-secondary hover:text-ink-primary transition-colors"
          >
            <X className="w-4 h-4" strokeWidth={1.7} />
          </button>
        </div>

        <div className="p-5 space-y-4 text-[12px] overflow-y-auto max-h-[75vh]">
          {/* VISAI Leaderboard Model Selector */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-ink-primary">
                โมเดล AI ถอดเสียงภาษาไทย (Open-Source ฟรี 100% · ไม่ใช้ Gemini)
              </span>
              <a
                href="https://thai-asr-leaderboard.visai.ai"
                target="_blank"
                rel="noreferrer"
                className="text-[11px] text-accent-blue hover:underline flex items-center gap-1"
              >
                <span>VISAI Leaderboard</span>
                <ExternalLink className="w-3 h-3" strokeWidth={1.6} />
              </a>
            </div>

            <div className="space-y-2">
              {THAI_ASR_MODELS.map((m) => {
                const active = selectedAsr === m.id;
                const isCachedNow = loadedState.ready && loadedState.modelId === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setDraft({ ...draft, asrEngine: m.id })}
                    className={`w-full text-left rounded-xl p-3 border transition-all ${
                      active
                        ? 'bg-accent-blue/12 border-accent-blue/65'
                        : 'apple-card hover:bg-hover/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-semibold text-ink-primary">
                          {m.label}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-accent-green/15 text-accent-green text-[10px] font-semibold">
                          {m.rankBadge}
                        </span>
                      </div>
                      <span className="text-[11px] font-mono tabular-nums text-ink-secondary">
                        {m.cerText}
                      </span>
                    </div>
                    <p className="text-[11px] text-ink-secondary mt-1 leading-relaxed">
                      {m.description}
                    </p>
                    <div className="mt-2 flex items-center justify-between text-[10px] text-ink-muted">
                      <span>{m.sizeText}</span>
                      {isCachedNow ? (
                        <span className="text-accent-green font-medium">
                          ● Loaded ({loadedState.device.toUpperCase()})
                        </span>
                      ) : (
                        <span className="font-mono">{m.hfRepo}</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Pre-load Model Action */}
            <div className="apple-card p-3 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div className="text-[11px] text-ink-secondary">
                  โหลดโมเดลเก็บไว้ในเบราว์เซอร์ล่วงหน้า (ครั้งต่อไปถอดเสียงไวขึ้นทันที)
                </div>
                <button
                  type="button"
                  onClick={() => void handlePreloadModel()}
                  disabled={preloading}
                  className="h-7 px-3 rounded-lg apple-btn-secondary text-[11px] font-medium flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" strokeWidth={1.6} />
                  <span>{preloading ? `${preloadProgress}%` : 'Pre-load Model'}</span>
                </button>
              </div>
              {preloadMsg ? (
                <div className="space-y-1">
                  <div className="text-[10px] text-ink-secondary truncate">{preloadMsg}</div>
                  {preloading ? (
                    <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-accent-green transition-all duration-200"
                        style={{ width: `${preloadProgress}%` }}
                      />
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>

          {/* Thai Fillers */}
          <div className="space-y-1.5">
            <label className="block font-semibold text-ink-primary">
              คำฟุ่มเฟือยภาษาไทย (Thai Fillers — คั่นด้วยคอมม่า)
            </label>
            <input
              value={fillersText}
              onChange={(e) => setFillersText(e.target.value)}
              className="w-full h-9 px-3 rounded-xl bg-elevated border border-hairline text-ink-primary outline-none focus:border-accent-blue"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="h-14 px-5 border-t border-hairline flex items-center justify-between bg-elevated/40">
          <div className="text-[11px] text-accent-green flex items-center gap-1.5 font-medium">
            {savedNotice ? (
              <>
                <Check className="w-3.5 h-3.5" strokeWidth={1.8} /> บันทึกการตั้งค่าแล้ว
              </>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="h-8 px-3.5 rounded-lg apple-btn-secondary text-[12px] font-medium text-ink-secondary"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="h-8 px-4 rounded-lg apple-btn-primary text-[12px] font-semibold"
            >
              Save
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
