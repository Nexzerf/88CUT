'use client';

import React, { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { DRIVE_FOLDER_NAME, disconnectDrive, driveAccountEmail, driveSession } from '@/lib/drive-upload';
import { connectAndSend } from '@/lib/studio-actions';
import { THAI_ASR_MODELS, disposeThaiAsr, loadThaiAsr, loadedAsrModelId, resolveAsrModel } from '@/lib/thai-asr-browser';
import { DEFAULT_GLOSSARY } from '@/lib/thai-correct';
import { useStudioStore } from '@/store/studio-store';
import type { AppSettings } from '@/types/timeline';
import { Segmented } from './ui/Segmented';
import { Sheet } from './ui/Sheet';
import { SwitchRow } from './ui/Switch';

type Engine = 'auto' | 'openthaigpt-2.1' | 'typhoon-edge';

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

const SETUP_STEPS = [
  'เปิด console.cloud.google.com สร้างโปรเจกต์ แล้วเปิดใช้ Google Drive API',
  'หน้า OAuth consent screen เลือก External กรอกชื่อแอปกับอีเมล แล้วกด Publish app (ถ้าค้างที่ Testing จะหลุดทุก 7 วัน)',
  'สร้าง OAuth client ID แบบ Web application แล้ววางลิงก์ด้านล่างในช่อง Authorized redirect URIs',
  'ที่ Vercel เพิ่ม Environment Variables ชื่อ GOOGLE_CLIENT_ID และ GOOGLE_CLIENT_SECRET แล้วกด Redeploy',
];

const DriveSection: React.FC<{ open: boolean; auto: boolean; setAuto: (v: boolean) => void }> = ({ open, auto, setAuto }) => {
  const drive = useStudioStore((s) => s.drive);
  const { setDrive, notify } = useStudioStore.getState();
  const [email, setEmail] = useState<string | null>(null);
  useEffect(() => {
    if (open) void driveSession().then(setDrive);
  }, [open, setDrive]);
  useEffect(() => {
    setEmail(null);
    if (!open || !drive.connected) return;
    let live = true;
    void driveAccountEmail().then((e) => live && setEmail(e));
    return () => {
      live = false;
    };
  }, [open, drive.connected]);

  const callback = typeof window === 'undefined' ? '' : `${window.location.origin}/drive/callback`;
  return (
    <section>
      <h3 className="mb-1.5 px-4 text-[13px] text-ink-secondary">ส่งงานเข้า Google Drive</h3>
      <div className="card divide-y divide-hairline">
        {drive.configured ? (
          <>
            <div className="flex min-h-[60px] items-center gap-3 py-2 pl-4 pr-3">
              <div className="min-w-0 flex-1">
                <div className="text-[15px]">{drive.connected ? 'เชื่อมแล้ว' : 'ยังไม่ได้เชื่อม'}</div>
                <div className="truncate text-[12px] text-ink-secondary">
                  {drive.connected ? (email ?? `เก็บในโฟลเดอร์ ${DRIVE_FOLDER_NAME}`) : 'เห็นเฉพาะไฟล์ที่แอปนี้ส่งขึ้นไปเท่านั้น'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!drive.connected) void connectAndSend();
                  else
                    void disconnectDrive().then(
                      () => setDrive({ configured: true, connected: false }),
                      () => notify('error', 'ยกเลิกไม่สำเร็จ เช็กเน็ตแล้วลองใหม่ครับ'),
                    );
                }}
                className={`${drive.connected ? 'btn-secondary' : 'btn-primary'} h-9 w-[76px] shrink-0 text-[13px]`}
              >
                {drive.connected ? 'เลิกเชื่อม' : 'เชื่อม'}
              </button>
            </div>
            <SwitchRow label="กดส่งงานแล้วอัปโหลดให้เลย" checked={auto} onChange={setAuto} ariaLabel="กดส่งงานแล้วอัปโหลดให้เลย" />
          </>
        ) : (
          <div className="px-4 py-3.5">
            <p className="text-[14px]">ตั้งค่าครั้งเดียวโดยเจ้าของเว็บ</p>
            <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-[13px] leading-relaxed text-ink-secondary">
              {SETUP_STEPS.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ol>
            <button
              type="button"
              onClick={() =>
                void navigator.clipboard.writeText(callback).then(
                  () => notify('success', 'คัดลอกลิงก์แล้ว'),
                  () => notify('error', 'คัดลอกไม่ได้ กดค้างที่ลิงก์เพื่อคัดลอกเองครับ'),
                )
              }
              className="btn-secondary mt-3 flex h-11 w-full items-center gap-2 px-3.5 text-[13px]"
            >
              <span className="min-w-0 flex-1 select-text truncate text-left">{callback}</span>
              <Copy className="h-4 w-4 shrink-0" />
            </button>
          </div>
        )}
      </div>
    </section>
  );
};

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
    settings.asrEngine === 'openthaigpt-2.1'
      ? 'openthaigpt-2.1'
      : settings.asrEngine === 'typhoon-edge' || settings.asrEngine === 'whisper-th-fast'
        ? 'typhoon-edge'
        : 'auto';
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
              note={`เครื่องนี้ใช้ ${resolveAsrModel('auto').label} (${resolveAsrModel('auto').sizeMb} MB)`}
              onPick={() => save({ asrEngine: 'auto' })}
              disabled={loading !== null}
            />
            {THAI_ASR_MODELS.map((m) => (
              <EngineRow
                key={m.id}
                on={engine === m.id}
                label={`${m.label} · ${m.sizeMb} MB`}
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
          <h3 className="mb-1.5 px-4 text-[13px] text-ink-secondary">ทำให้อัตโนมัติทุกครั้งที่ตัด</h3>
          <div className="card divide-y divide-hairline">
            <SwitchRow label="ตัดเสียงรบกวน" checked={settings.cleanVoice} onChange={(cleanVoice) => save({ cleanVoice })} ariaLabel="ตัดเสียงรบกวน" />
            <SwitchRow label="เกรดสี" checked={settings.colorGrade} onChange={(colorGrade) => save({ colorGrade })} ariaLabel="เกรดสี" />
            <SwitchRow
              label="โหมดสัมภาษณ์"
              hint="เจอคำถามซ้ำจะเก็บไว้ครั้งเดียว แล้วเอาคำตอบที่เด็ดสุดขึ้นก่อน"
              checked={settings.groupInterviews}
              onChange={(groupInterviews) => save({ groupInterviews })}
              ariaLabel="โหมดสัมภาษณ์"
            />
          </div>
        </section>

        <DriveSection open={open} auto={settings.sendToDrive} setAuto={(sendToDrive) => save({ sendToDrive })} />

        <section>
          <h3 className="mb-1.5 px-4 text-[13px] text-ink-secondary">ซับ</h3>
          <label className="card mb-2.5 block px-4 py-3">
            <span className="text-[13px] text-ink-secondary">คำที่ AI ชอบฟังผิด (บรรทัดละคำ: ที่ได้ยิน = ที่ถูก)</span>
            <textarea
              key={String(open)}
              rows={5}
              defaultValue={(settings.glossary ?? DEFAULT_GLOSSARY).join('\n')}
              onBlur={(e) =>
                save({
                  glossary: e.target.value
                    .split('\n')
                    .map((l) => l.trim())
                    .filter((l) => /^.+=.+$/.test(l)),
                })
              }
              className="field mt-1.5 h-auto resize-none py-2.5 leading-relaxed"
            />
          </label>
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

        <p className="px-4 text-[11px] leading-relaxed text-ink-muted">
          ถอดเสียง: Typhoon ASR Edge (SCB 10X, CC BY-SA 4.0) และ OpenThai Whisper · ตัดเสียงรบกวน: DPDFNet (Ceva, Apache 2.0)
        </p>
      </div>
    </Sheet>
  );
};
