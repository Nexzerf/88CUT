'use client';

import React, { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { THAI_ASR_MODELS, asrSizeMb, disposeThaiAsr, loadThaiAsr, loadedAsrModelId, resolveAsrModel } from '@/lib/thai-asr-browser';
import { useStudioStore } from '@/store/studio-store';
import type { AppSettings } from '@/types/timeline';
import { Segmented } from './ui/Segmented';
import { Sheet } from './ui/Sheet';

type Engine = 'auto' | 'openthaigpt-2.1' | 'whisper-th-fast';

const EngineRow: React.FC<{ on: boolean; label: string; note: string; onPick: () => void; disabled: boolean }> = ({
  on,
  label,
  note,
  onPick,
  disabled,
}) => (
  <button
    type="button"
    role="radio"
    aria-checked={on}
    disabled={disabled}
    onClick={onPick}
    className="flex min-h-[56px] w-full items-center gap-3 px-4 py-2 text-left disabled:opacity-50"
  >
    <span className="min-w-0 flex-1">
      <span className="block text-[15px]">{label}</span>
      <span className="block text-[12px] text-ink-secondary">{note}</span>
    </span>
    <Check className={`h-[18px] w-[18px] shrink-0 text-accent-blue ${on ? '' : 'invisible'}`} strokeWidth={2.8} />
  </button>
);

export const SettingsModal: React.FC = () => {
  const open = useStudioStore((s) => s.settingsOpen);
  const setOpen = useStudioStore((s) => s.setSettingsOpen);
  const settings = useStudioStore((s) => s.settings);
  const setSettings = useStudioStore((s) => s.setSettings);
  const theme = useStudioStore((s) => s.theme);
  const toggleTheme = useStudioStore((s) => s.toggleTheme);
  const notify = useStudioStore((s) => s.notify);
  const [loading, setLoading] = useState<{ ratio: number; text: string } | null>(null);
  const [loadedId, setLoadedId] = useState<string | null>(null);

  useEffect(() => {
    if (open) setLoadedId(loadedAsrModelId());
  }, [open]);

  if (!settings) return null;
  const engine: Engine =
    settings.asrEngine === 'openthaigpt-2.1' || settings.asrEngine === 'whisper-th-fast' ? settings.asrEngine : 'auto';
  const model = resolveAsrModel(engine);
  const ready = loadedId === model.id;
  const save = (patch: Partial<AppSettings>) => setSettings({ ...settings, ...patch });

  const preload = async () => {
    setLoading({ ratio: 0, text: 'กำลังเชื่อมต่อ' });
    try {
      await loadThaiAsr(model, (p) =>
        setLoading({ ratio: p.ratio, text: `${Math.round(p.loadedMb)} / ${Math.round(p.totalMb)} MB` }),
      );
      setLoadedId(model.id);
    } catch (err) {
      if (useStudioStore.getState().settingsOpen) {
        notify('error', err instanceof Error && /[ก-๙]/.test(err.message) ? err.message : 'ดาวน์โหลดไม่สำเร็จ เช็กเน็ตแล้วลองใหม่ครับ');
      }
    } finally {
      setLoading(null);
    }
  };
  const close = () => {
    // Leaving mid-download would keep using data with nothing on screen to show it.
    if (loading) disposeThaiAsr();
    setOpen(false);
  };

  return (
    <Sheet open={open} onClose={close} title="ตั้งค่า" width={460}>
      <div className="scroll space-y-5 px-5 pb-6 pt-3">
        <section>
          <h3 className="mb-1.5 px-4 text-[13px] text-ink-secondary">AI ถอดเสียงภาษาไทย</h3>
          <div className="card divide-y divide-hairline" role="radiogroup" aria-label="AI ถอดเสียงภาษาไทย">
            <EngineRow
              on={engine === 'auto'}
              label="เลือกให้อัตโนมัติ"
              note={`เครื่องนี้ใช้ ${resolveAsrModel('auto').label} (${asrSizeMb(resolveAsrModel('auto'))} MB)`}
              onPick={() => save({ asrEngine: 'auto' })}
              disabled={loading !== null}
            />
            {THAI_ASR_MODELS.map((m) => (
              <EngineRow
                key={m.id}
                on={engine === m.id}
                label={`${m.label} · ${asrSizeMb(m)} MB`}
                note={m.description}
                onPick={() => save({ asrEngine: m.id })}
                disabled={loading !== null}
              />
            ))}
          </div>

          {/* Same height idle, loading and ready. */}
          <div className="card mt-2.5 flex h-[64px] items-center gap-4 pl-4 pr-3">
            <div className="min-w-0 flex-1">
              <div className="truncate text-[14px]">{ready ? 'โมเดลพร้อมใช้แล้ว' : 'โหลดโมเดลไว้ล่วงหน้า'}</div>
              {loading ? (
                <div className="mt-1.5 flex items-center gap-2.5">
                  <div className="h-[5px] flex-1 overflow-hidden rounded-full bg-fill/25">
                    <div
                      className="h-full origin-left rounded-full bg-accent-blue transition-transform duration-300"
                      style={{ transform: `scaleX(${Math.max(0.02, loading.ratio)})` }}
                    />
                  </div>
                  <span className="w-[86px] text-right text-[11px] tabular-nums text-ink-secondary">{loading.text}</span>
                </div>
              ) : (
                <div className="truncate text-[12px] text-ink-secondary">โหลดครั้งเดียว เก็บไว้ในเครื่อง</div>
              )}
            </div>
            <button
              type="button"
              onClick={loading ? () => disposeThaiAsr() : () => void preload()}
              disabled={ready}
              className="btn-secondary h-9 w-[76px] shrink-0 text-[13px]"
            >
              {ready ? 'พร้อม' : loading ? 'หยุด' : 'โหลด'}
            </button>
          </div>
        </section>

        <section>
          <h3 className="mb-1.5 px-4 text-[13px] text-ink-secondary">ซับ</h3>
          <label className="card block px-4 py-3">
            <span className="text-[13px] text-ink-secondary">คำที่ตัดทิ้งจากซับ (คั่นด้วยจุลภาค)</span>
            <input
              key={String(open)}
              defaultValue={settings.thaiFillers.join(', ')}
              onBlur={(e) =>
                save({
                  thaiFillers: e.target.value
                    .split(',')
                    .map((w) => w.trim())
                    .filter(Boolean),
                })
              }
              className="field mt-1.5"
            />
          </label>
        </section>

        <section>
          <h3 className="mb-1.5 px-4 text-[13px] text-ink-secondary">หน้าตาแอป</h3>
          <div className="card p-2.5">
            <Segmented
              value={theme}
              options={[
                { value: 'dark', label: 'มืด' },
                { value: 'light', label: 'สว่าง' },
              ]}
              onChange={toggleTheme}
              ariaLabel="ธีม"
            />
          </div>
        </section>
      </div>
    </Sheet>
  );
};
