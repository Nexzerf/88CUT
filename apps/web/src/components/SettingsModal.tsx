'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  Cpu,
  Download,
  HardDrive,
  Mic,
  Webhook,
  X,
} from 'lucide-react';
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

  // 1-Click Offline AI Pack Installer state
  const [installProfile, setInstallProfile] = useState<'cpu' | 'cuda'>('cpu');
  const [installingAi, setInstallingAi] = useState(false);
  const [installStage, setInstallStage] = useState('');
  const [installProgress, setInstallProgress] = useState(0);
  const [installLogs, setInstallLogs] = useState<string[]>([]);
  const [installResult, setInstallResult] = useState<{ ok: boolean; msg: string } | null>(null);

  const refreshHealth = async () => {
    try {
      const r = await fetch('/api/system/health');
      if (r.ok) {
        const d = (await r.json()) as HealthPayload;
        setHealth(d);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (!open || !settings) return;
    setDraft(structuredClone(settings));
    setFillersText(settings.thaiFillers.join(', '));
    setDriveTest(null);
    void refreshHealth();
  }, [open, settings]);

  if (!open || !draft) return null;

  const backends = health?.worker?.backends ?? {};
  const allOfflineAiInstalled = Boolean(
    backends.faster_whisper &&
      backends.thonburian_whisper &&
      backends.mediapipe &&
      backends.multilingual_clip,
  );

  async function handleInstallAiPack() {
    setInstallingAi(true);
    setInstallStage('Starting Offline AI Pack Installer…');
    setInstallProgress(4);
    setInstallLogs([]);
    setInstallResult(null);

    try {
      const res = await fetch('/api/system/install-ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profile: installProfile }),
      });
      if (!res.ok || !res.body) {
        setInstallResult({ ok: false, msg: `Installer request failed (${res.status})` });
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const chunks = buffer.split('\n\n');
        buffer = chunks.pop() ?? '';

        for (const chunk of chunks) {
          let eventName = 'message';
          let dataStr = '';
          for (const line of chunk.split('\n')) {
            if (line.startsWith('event:')) eventName = line.slice(6).trim();
            else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
          }
          if (!dataStr) continue;
          try {
            const parsed = JSON.parse(dataStr) as Record<string, unknown>;
            if (eventName === 'progress') {
              if (parsed.stage) setInstallStage(String(parsed.stage));
              if (typeof parsed.progress === 'number') setInstallProgress(parsed.progress);
              if (parsed.log) {
                setInstallLogs((prev) => [...prev.slice(-80), String(parsed.log)]);
              }
            } else if (eventName === 'complete') {
              setInstallProgress(100);
              setInstallStage('Offline AI Pack Installed');
              setInstallResult({
                ok: true,
                msg: String(parsed.message ?? 'Offline AI Pack ready!'),
              });
              await refreshHealth();
            } else if (eventName === 'error') {
              setInstallResult({
                ok: false,
                msg: String(parsed.error ?? 'Installation failed'),
              });
            }
          } catch {
            // ignore malformed chunk
          }
        }
      }
    } catch (err) {
      setInstallResult({
        ok: false,
        msg: err instanceof Error ? err.message : 'Installation failed',
      });
    } finally {
      setInstallingAi(false);
    }
  }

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

  const capabilityItems: Array<{ key: string; label: string }> = [
    { key: 'thonburian_whisper', label: 'Thonburian Whisper' },
    { key: 'faster_whisper', label: 'Faster-Whisper' },
    { key: 'mediapipe', label: 'MediaPipe Face-Track' },
    { key: 'multilingual_clip', label: 'Multilingual CLIP' },
    { key: 'pythainlp', label: 'PyThaiNLP' },
    { key: 'librosa', label: 'Librosa BPM' },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-[2px]"
        onClick={() => setSettingsOpen(false)}
      />

      <div className="relative z-10 w-full max-w-[660px] max-h-[88vh] rounded-xl bg-panel border border-hairline shadow-2xl flex flex-col overflow-hidden">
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
          <div className="rounded-lg bg-elevated border border-hairline p-3 space-y-2.5">
            <div className="flex flex-wrap items-center gap-3 text-[11px]">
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

            {/* Live Offline AI Capability Badges */}
            <div className="flex flex-wrap gap-1.5">
              {capabilityItems.map((cap) => {
                const ready = Boolean(backends[cap.key]);
                return (
                  <span
                    key={cap.key}
                    className={`px-2 py-0.5 rounded text-[10px] font-medium border flex items-center gap-1 ${
                      ready
                        ? 'bg-accent-green/10 border-accent-green/35 text-accent-green'
                        : 'bg-panel border-hairline text-ink-muted'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        ready ? 'bg-accent-green' : 'bg-accent-amber'
                      }`}
                    />
                    {cap.label}
                  </span>
                );
              })}
            </div>
          </div>

          {/* 1-Click Offline AI Pack Installer */}
          <div className="rounded-lg bg-elevated border border-hairline p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[12px] font-semibold text-ink-primary flex items-center gap-1.5">
                  <Download className="w-3.5 h-3.5 text-accent-blue" strokeWidth={1.5} />
                  1-Click Offline AI Pack (Thai Whisper + MediaPipe + CLIP)
                </div>
                <div className="text-[11px] text-ink-secondary mt-0.5">
                  {allOfflineAiInstalled
                    ? 'All local offline AI models are installed and active.'
                    : 'Installs local Thai speech recognition, Face-Track Reframe & B-Roll CLIP matching in 1 click (no manual Python setup needed).'}
                </div>
              </div>
              {allOfflineAiInstalled ? (
                <span className="px-2 py-0.5 rounded bg-accent-green/15 text-accent-green text-[11px] font-medium shrink-0">
                  Installed
                </span>
              ) : null}
            </div>

            <div className="flex items-center gap-2">
              <div className="grid grid-cols-2 rounded-md bg-panel border border-hairline p-0.5 w-52 shrink-0">
                <button
                  type="button"
                  disabled={installingAi}
                  onClick={() => setInstallProfile('cpu')}
                  className={`py-1 rounded text-[11px] font-medium transition-colors ${
                    installProfile === 'cpu'
                      ? 'bg-hover text-ink-primary'
                      : 'text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  CPU (Universal)
                </button>
                <button
                  type="button"
                  disabled={installingAi}
                  onClick={() => setInstallProfile('cuda')}
                  className={`py-1 rounded text-[11px] font-medium transition-colors ${
                    installProfile === 'cuda'
                      ? 'bg-hover text-ink-primary'
                      : 'text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  NVIDIA GPU
                </button>
              </div>

              <button
                type="button"
                disabled={installingAi}
                onClick={() => void handleInstallAiPack()}
                className="flex-1 h-8 px-3 rounded-md bg-accent-blue text-white text-[12px] font-medium hover:bg-accent-blue/90 disabled:opacity-50 flex items-center justify-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span className="tabular-nums">
                  {installingAi
                    ? `Installing ${installProgress}%`
                    : allOfflineAiInstalled
                      ? 'Reinstall / Switch CPU ↔ GPU'
                      : 'Install Offline AI Pack'}
                </span>
              </button>
            </div>

            {installingAi || installProgress > 0 ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-ink-secondary truncate">{installStage}</span>
                  <span className="font-mono tabular-nums text-ink-primary">
                    {installProgress}%
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-panel overflow-hidden">
                  <div
                    className="h-full bg-accent-blue transition-all duration-300"
                    style={{ width: `${installProgress}%` }}
                  />
                </div>
              </div>
            ) : null}

            {installLogs.length > 0 ? (
              <pre className="max-h-28 overflow-y-auto p-2 rounded bg-panel border border-hairline text-[10px] font-mono text-ink-secondary whitespace-pre-wrap break-all">
                {installLogs.slice(-20).join('\n')}
              </pre>
            ) : null}

            {installResult ? (
              <div
                className={`text-[11px] flex items-center gap-1.5 ${
                  installResult.ok ? 'text-accent-green' : 'text-accent-red'
                }`}
              >
                {installResult.ok ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                )}
                <span>{installResult.msg}</span>
              </div>
            ) : null}
          </div>

          {/* Section 1: Offline Thai/English ASR Engine */}
          <div className="space-y-2.5 pt-2 border-t border-hairline">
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
