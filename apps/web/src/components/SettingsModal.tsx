'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, Cloud, Cpu, HardDrive, Mic, Webhook, X, AlertCircle } from 'lucide-react';
import { useStudioStore } from '@/store/studio-store';
import type { AppSettings, AsrEngine } from '@/types/timeline';

interface HealthPayload {
  ffmpeg?: { available: boolean; hasNvenc: boolean; version: string };
  worker?: {
    status: string;
    device?: string;
    compute_type?: string;
    backends?: Record<string, boolean>;
  };
  ollama?: { available: boolean; models: string[] };
  driveConfigured?: boolean;
  inboxPath?: string;
}

export const SettingsModal: React.FC = () => {
  const open = useStudioStore((s) => s.settingsOpen);
  const settings = useStudioStore((s) => s.settings);
  const setSettingsOpen = useStudioStore((s) => s.setSettingsOpen);
  const setSettings = useStudioStore((s) => s.setSettings);

  const [draft, setDraft] = useState<AppSettings | null>(null);
  const [fillersText, setFillersText] = useState('');
  const [saving, setSaving] = useState(false);
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [driveTest, setDriveTest] = useState<{ ok: boolean; msg: string } | null>(null);
  const [testingDrive, setTestingDrive] = useState(false);

  useEffect(() => {
    if (!open || !settings) return;
    setDraft(structuredClone(settings));
    setFillersText(settings.thaiFillers.join(', '));
    setDriveTest(null);
    void fetch('/api/system/health')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: HealthPayload | null) => setHealth(d))
      .catch(() => {});
  }, [open, settings]);

  if (!open || !draft) return null;

  async function handleSave() {
    if (!draft) return;
    setSaving(true);
    try {
      const thaiFillers = fillersText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...draft, thaiFillers }),
      });
      if (res.ok) {
        const data = (await res.json()) as { settings: AppSettings };
        setSettings(data.settings);
        setSettingsOpen(false);
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleTestDrive() {
    if (!draft) return;
    setTestingDrive(true);
    setDriveTest(null);
    try {
      const res = await fetch('/api/drive/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      const data = (await res.json()) as {
        ok: boolean;
        email?: string;
        folderName?: string;
        error?: string;
      };
      if (data.ok) {
        setDriveTest({
          ok: true,
          msg: `Connected as ${data.email ?? 'Google Account'}${
            data.folderName ? ` · Folder: ${data.folderName}` : ''
          }`,
        });
      } else {
        setDriveTest({ ok: false, msg: data.error || 'Connection failed' });
      }
    } finally {
      setTestingDrive(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-[2px]"
        onClick={() => setSettingsOpen(false)}
      />

      <div className="relative z-10 w-full max-w-[620px] max-h-[86vh] rounded-xl bg-panel border border-hairline shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="h-12 px-4 border-b border-hairline flex items-center justify-between">
          <span className="text-[14px] font-semibold text-ink-primary">88CUT Preferences</span>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            className="p-1 rounded hover:bg-hover text-ink-secondary hover:text-ink-primary"
          >
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {/* System Hardware Status Strip */}
          <div className="rounded-lg bg-elevated border border-hairline p-3 flex flex-wrap items-center gap-3 text-[11px]">
            <span className="flex items-center gap-1.5 text-ink-primary font-medium">
              <HardDrive className="w-3.5 h-3.5 text-accent-blue" strokeWidth={1.5} />
              AI Worker:{' '}
              <span
                className={
                  health?.worker?.status === 'ok' ? 'text-accent-green' : 'text-accent-amber'
                }
              >
                {health?.worker?.status === 'ok'
                  ? `Online (${health.worker.device?.toUpperCase()} ${health.worker.compute_type})`
                  : 'Offline'}
              </span>
            </span>
            <span className="text-ink-muted">|</span>
            <span className="text-ink-secondary">
              FFmpeg:{' '}
              <strong className="text-ink-primary">
                {health?.ffmpeg?.available
                  ? health.ffmpeg.hasNvenc
                    ? 'Ready (NVENC)'
                    : 'Ready (CPU x264)'
                  : 'Missing'}
              </strong>
            </span>
            <span className="text-ink-muted">|</span>
            <span className="text-ink-secondary">
              Ollama:{' '}
              <strong className="text-ink-primary">
                {health?.ollama?.available ? `${health.ollama.models.length} models` : 'Offline'}
              </strong>
            </span>
          </div>

          {/* Section 1: Offline Thai/English ASR Engine */}
          <div className="space-y-2.5">
            <div className="text-[12px] font-semibold text-ink-primary flex items-center gap-1.5">
              <Mic className="w-3.5 h-3.5 text-accent-blue" strokeWidth={1.5} />
              Offline Thai / English ASR Engine
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['thonburian-whisper', 'Thonburian Whisper', 'Best Thai + EN accuracy'],
                  ['faster-whisper', 'Faster-Whisper', 'Quantized int8 / CUDA'],
                  ['sherpa-onnx-zipformer', 'Thai Zipformer', 'Ultra low-RAM CPU'],
                ] as Array<[AsrEngine, string, string]>
              ).map(([engine, title, sub]) => (
                <button
                  key={engine}
                  type="button"
                  onClick={() => setDraft({ ...draft, asrEngine: engine })}
                  className={`p-2.5 rounded-lg border text-left transition-colors ${
                    draft.asrEngine === engine
                      ? 'bg-accent-blue/15 border-accent-blue/50'
                      : 'bg-elevated border-hairline hover:bg-hover'
                  }`}
                >
                  <div className="text-[12px] font-medium text-ink-primary">{title}</div>
                  <div className="text-[10px] text-ink-muted mt-0.5">{sub}</div>
                </button>
              ))}
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-ink-secondary">
                Thai Filler Words to Flag (comma-separated)
              </label>
              <input
                type="text"
                value={fillersText}
                onChange={(e) => setFillersText(e.target.value)}
                className="w-full h-8 px-2.5 rounded bg-elevated border border-hairline text-[12px] text-ink-primary outline-none focus:border-accent-blue"
              />
            </div>
          </div>

          {/* Section 2: Hybrid Zero-Cost AI Director */}
          <div className="space-y-2.5 pt-2 border-t border-hairline">
            <div className="text-[12px] font-semibold text-ink-primary flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 text-accent-blue" strokeWidth={1.5} />
              Zero-Cost AI Director (Gemini Free Tier → Ollama → Deterministic)
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="text-[11px] text-ink-secondary">Mode</label>
                <select
                  value={draft.aiProviderMode}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      aiProviderMode: e.target.value as AppSettings['aiProviderMode'],
                    })
                  }
                  className="w-full h-8 px-2.5 rounded bg-elevated border border-hairline text-[12px] text-ink-primary outline-none"
                >
                  <option value="hybrid-free" className="bg-panel">
                    Hybrid Free (Gemini → Ollama → Offline)
                  </option>
                  <option value="offline" className="bg-panel">
                    100% Offline (Ollama → Deterministic)
                  </option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-ink-secondary">Gemini Model</label>
                <input
                  type="text"
                  value={draft.geminiModel}
                  onChange={(e) => setDraft({ ...draft, geminiModel: e.target.value })}
                  className="w-full h-8 px-2.5 rounded bg-elevated border border-hairline text-[12px] text-ink-primary outline-none"
                />
              </div>
              <div className="col-span-2 space-y-1">
                <label className="text-[11px] text-ink-secondary">
                  Google AI Studio Free API Key (optional)
                </label>
                <input
                  type="password"
                  placeholder="AIza..."
                  value={draft.geminiApiKey}
                  onChange={(e) => setDraft({ ...draft, geminiApiKey: e.target.value })}
                  className="w-full h-8 px-2.5 rounded bg-elevated border border-hairline text-[12px] text-ink-primary outline-none focus:border-accent-blue"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-ink-secondary">Ollama URL</label>
                <input
                  type="text"
                  value={draft.ollamaBaseUrl}
                  onChange={(e) => setDraft({ ...draft, ollamaBaseUrl: e.target.value })}
                  className="w-full h-8 px-2.5 rounded bg-elevated border border-hairline text-[12px] text-ink-primary outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-ink-secondary">Ollama Model</label>
                <input
                  type="text"
                  value={draft.ollamaModel}
                  onChange={(e) => setDraft({ ...draft, ollamaModel: e.target.value })}
                  className="w-full h-8 px-2.5 rounded bg-elevated border border-hairline text-[12px] text-ink-primary outline-none"
                />
              </div>
            </div>
          </div>

          {/* Section 3: Google Drive Personal OAuth2 */}
          <div className="space-y-2.5 pt-2 border-t border-hairline">
            <div className="flex items-center justify-between">
              <div className="text-[12px] font-semibold text-ink-primary flex items-center gap-1.5">
                <Cloud className="w-3.5 h-3.5 text-accent-green" strokeWidth={1.5} />
                Google Drive Auto-Upload (Personal OAuth2)
              </div>
              <label className="flex items-center gap-2 text-[11px] text-ink-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.driveAutoUpload}
                  onChange={(e) => setDraft({ ...draft, driveAutoUpload: e.target.checked })}
                  className="accent-accent-blue"
                />
                Auto-upload after render
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                placeholder="GOOGLE_CLIENT_ID"
                value={draft.googleClientId}
                onChange={(e) => setDraft({ ...draft, googleClientId: e.target.value })}
                className="h-8 px-2.5 rounded bg-elevated border border-hairline text-[12px] text-ink-primary outline-none"
              />
              <input
                type="password"
                placeholder="GOOGLE_CLIENT_SECRET"
                value={draft.googleClientSecret}
                onChange={(e) => setDraft({ ...draft, googleClientSecret: e.target.value })}
                className="h-8 px-2.5 rounded bg-elevated border border-hairline text-[12px] text-ink-primary outline-none"
              />
              <input
                type="password"
                placeholder="GOOGLE_REFRESH_TOKEN"
                value={draft.googleRefreshToken}
                onChange={(e) => setDraft({ ...draft, googleRefreshToken: e.target.value })}
                className="h-8 px-2.5 rounded bg-elevated border border-hairline text-[12px] text-ink-primary outline-none"
              />
              <input
                type="text"
                placeholder="GOOGLE_DRIVE_FOLDER_ID"
                value={draft.googleDriveFolderId}
                onChange={(e) => setDraft({ ...draft, googleDriveFolderId: e.target.value })}
                className="h-8 px-2.5 rounded bg-elevated border border-hairline text-[12px] text-ink-primary outline-none"
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => void handleTestDrive()}
                disabled={testingDrive}
                className="h-7 px-3 rounded bg-elevated border border-hairline hover:bg-hover text-[11px] font-medium text-ink-primary"
              >
                {testingDrive ? 'Testing…' : 'Test Google Drive Connection'}
              </button>
              {driveTest ? (
                <span
                  className={`text-[11px] flex items-center gap-1 ${
                    driveTest.ok ? 'text-accent-green' : 'text-accent-red'
                  }`}
                >
                  {driveTest.ok ? (
                    <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5" strokeWidth={1.5} />
                  )}
                  {driveTest.msg}
                </span>
              ) : null}
            </div>
          </div>

          {/* Section 4: Watch Folder & Webhook */}
          <div className="space-y-2.5 pt-2 border-t border-hairline">
            <div className="text-[12px] font-semibold text-ink-primary flex items-center gap-1.5">
              <Webhook className="w-3.5 h-3.5 text-ink-secondary" strokeWidth={1.5} />
              Watch Folder &amp; Discord Webhook Notifications
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-ink-secondary">
                Webhook URL (Discord-compatible JSON POST on batch complete/failure)
              </label>
              <input
                type="url"
                placeholder="https://discord.com/api/webhooks/..."
                value={draft.webhookUrl}
                onChange={(e) => setDraft({ ...draft, webhookUrl: e.target.value })}
                className="w-full h-8 px-2.5 rounded bg-elevated border border-hairline text-[12px] text-ink-primary outline-none focus:border-accent-blue"
              />
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="h-12 px-4 border-t border-hairline flex items-center justify-end gap-2 bg-elevated/40">
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            className="h-8 px-3 rounded-md bg-panel border border-hairline hover:bg-hover text-[12px] text-ink-secondary hover:text-ink-primary"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="h-8 px-4 rounded-md bg-accent-blue text-white text-[12px] font-medium hover:bg-accent-blue/90 disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save Preferences'}
          </button>
        </div>
      </div>
    </div>
  );
};
