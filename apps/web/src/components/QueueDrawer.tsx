'use client';

import React, { useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FolderOpen,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react';
import { useStudioStore } from '@/store/studio-store';
import type { BatchJobRecord } from '@/types/timeline';

type QueueTab = 'queued' | 'awaiting_review' | 'completed' | 'failed';

export const QueueDrawer: React.FC = () => {
  const open = useStudioStore((s) => s.queueDrawerOpen);
  const queue = useStudioStore((s) => s.queue);
  const styles = useStudioStore((s) => s.styles);

  const setQueueDrawerOpen = useStudioStore((s) => s.setQueueDrawerOpen);
  const setActiveProjectId = useStudioStore((s) => s.setActiveProjectId);
  const upsertProject = useStudioStore((s) => s.upsertProject);
  const setRightTab = useStudioStore((s) => s.setRightTab);

  const [tab, setTab] = useState<QueueTab>('queued');
  const [inboxNotice, setInboxNotice] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedErrorId, setExpandedErrorId] = useState<string | null>(null);

  if (!open) return null;

  const activeJob = queue.jobs.find((j) =>
    ['processing', 'rendering', 'uploading'].includes(j.status),
  );
  const queuedJobs = queue.jobs.filter((j) => j.status === 'queued');
  const reviewJobs = queue.jobs.filter((j) => j.status === 'awaiting_review');
  const completedJobs = queue.jobs.filter((j) => j.status === 'completed');
  const failedJobs = queue.jobs.filter((j) => j.status === 'failed' || j.status === 'cancelled');

  const styleName = (styleId: string) =>
    styles.find((s) => s.id === styleId)?.name ?? styleId;

  const sourceBasename = (p: string) => {
    const parts = p.split(/[\\/]/).filter(Boolean);
    return parts[parts.length - 1] || p;
  };

  async function postQueueControl(payload: Record<string, unknown>) {
    await fetch('/api/queue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  }

  async function postJobAction(jobId: string, action: 'cancel' | 'retry' | 'approve') {
    await fetch(`/api/queue/${jobId}/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    });
  }

  async function handleOpenInbox() {
    const res = await fetch('/api/system/open-inbox', { method: 'POST' });
    if (res.ok) {
      const data = (await res.json()) as { inboxPath: string; note: string };
      setInboxNotice(`${data.inboxPath} — ${data.note}`);
    }
  }

  async function handleInspectDraft(job: BatchJobRecord) {
    if (!job.projectId) return;
    const res = await fetch(`/api/projects/${job.projectId}`);
    if (res.ok) {
      const data = (await res.json()) as { project: Parameters<typeof upsertProject>[0] };
      upsertProject(data.project, true);
      setActiveProjectId(data.project.id);
      setRightTab('captions');
      setQueueDrawerOpen(false);
    }
  }

  function copyLink(id: string, url: string) {
    void navigator.clipboard?.writeText(url);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  }

  const listByTab: Record<QueueTab, BatchJobRecord[]> = {
    queued: queuedJobs,
    awaiting_review: reviewJobs,
    completed: completedJobs,
    failed: failedJobs,
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="absolute inset-0 bg-black/55 backdrop-blur-[2px]"
        onClick={() => setQueueDrawerOpen(false)}
      />

      <div className="relative z-10 w-full max-w-[460px] h-full bg-panel border-l border-hairline shadow-2xl flex flex-col">
        {/* Header */}
        <div className="h-12 px-4 border-b border-hairline flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-[14px] font-semibold text-ink-primary">Batch Queue &amp; Watch Folder</span>
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                queue.watcherActive
                  ? 'bg-accent-green/15 text-accent-green'
                  : 'bg-elevated text-ink-muted'
              }`}
            >
              {queue.watcherActive ? 'Watching' : 'Paused'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setQueueDrawerOpen(false)}
            className="p-1 rounded hover:bg-hover text-ink-secondary hover:text-ink-primary"
          >
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        {/* Controls Bar */}
        <div className="p-3.5 border-b border-hairline space-y-2.5 bg-elevated/40">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  void postQueueControl({
                    action: 'toggleWatchFolder',
                    enabled: !queue.watcherActive,
                  })
                }
                className={`h-7 px-2.5 rounded-md border text-[11px] font-medium transition-colors ${
                  queue.watcherActive
                    ? 'bg-accent-green/15 border-accent-green/40 text-accent-green'
                    : 'bg-panel border-hairline text-ink-secondary hover:text-ink-primary'
                }`}
              >
                Watch Folder: {queue.watcherActive ? 'Active' : 'Paused'}
              </button>

              <button
                type="button"
                onClick={() =>
                  void postQueueControl({
                    action: 'togglePause',
                    paused: !queue.queuePaused,
                  })
                }
                className="h-7 px-2.5 rounded-md bg-panel border border-hairline hover:bg-hover text-[11px] font-medium text-ink-primary flex items-center gap-1"
              >
                {queue.queuePaused ? (
                  <>
                    <Play className="w-3 h-3" strokeWidth={1.5} /> Resume Queue
                  </>
                ) : (
                  <>
                    <Pause className="w-3 h-3" strokeWidth={1.5} /> Pause Queue
                  </>
                )}
              </button>
            </div>

            <button
              type="button"
              onClick={() => void postQueueControl({ action: 'scanNow' })}
              title="Scan inbox folders now"
              className="h-7 w-7 rounded-md bg-panel border border-hairline hover:bg-hover flex items-center justify-center text-ink-secondary hover:text-ink-primary"
            >
              <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="grid grid-cols-2 rounded-md bg-panel border border-hairline p-0.5 flex-1">
              {(
                [
                  ['full_auto', 'Full Auto'],
                  ['draft_only', 'Auto-Draft'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() =>
                    void postQueueControl({ action: 'setAutomationMode', automationMode: mode })
                  }
                  className={`py-1 rounded text-[11px] font-medium transition-colors ${
                    queue.automationMode === mode
                      ? 'bg-hover text-ink-primary'
                      : 'text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void handleOpenInbox()}
              className="h-7 px-2.5 rounded-md bg-panel border border-hairline hover:bg-hover text-[11px] font-medium text-ink-primary flex items-center gap-1.5"
            >
              <FolderOpen className="w-3.5 h-3.5 text-accent-blue" strokeWidth={1.5} />
              <span>Open Inbox Folder</span>
            </button>
          </div>

          {inboxNotice ? (
            <div className="text-[11px] font-mono text-ink-secondary bg-panel border border-hairline rounded px-2.5 py-1.5 break-all">
              {inboxNotice}
            </div>
          ) : null}
        </div>

        {/* Active Job Card */}
        {activeJob ? (
          <div className="p-3.5 border-b border-hairline bg-accent-blue/5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="h-2 w-2 rounded-full bg-accent-blue animate-queue-pulse shrink-0" />
                <span className="text-[12px] font-semibold text-ink-primary truncate">
                  {sourceBasename(activeJob.sourcePath)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void postJobAction(activeJob.id, 'cancel')}
                className="h-6 px-2 rounded bg-accent-red/15 text-accent-red text-[11px] font-medium hover:bg-accent-red/25"
              >
                Cancel
              </button>
            </div>
            <div className="flex items-center justify-between text-[11px] text-ink-secondary">
              <span className="truncate">{activeJob.stage}</span>
              <span className="font-mono tabular-nums text-ink-primary">
                {Math.round(activeJob.progress)}%
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-elevated overflow-hidden">
              <div
                className="h-full bg-accent-blue transition-all duration-300"
                style={{ width: `${activeJob.progress}%` }}
              />
            </div>
          </div>
        ) : null}

        {/* Section Tabs */}
        <div className="px-3.5 pt-2.5 border-b border-hairline flex items-center gap-1">
          {(
            [
              ['queued', `Queued (${queuedJobs.length})`],
              ['awaiting_review', `Review (${reviewJobs.length})`],
              ['completed', `Done (${completedJobs.length})`],
              ['failed', `Failed (${failedJobs.length})`],
            ] as Array<[QueueTab, string]>
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`px-2.5 pb-2 text-[11px] font-medium tabular-nums border-b-2 transition-colors ${
                tab === k
                  ? 'border-accent-blue text-ink-primary'
                  : 'border-transparent text-ink-secondary hover:text-ink-primary'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Bulk Approve Action for Awaiting Review */}
        {tab === 'awaiting_review' && reviewJobs.length > 0 ? (
          <div className="px-3.5 py-2 border-b border-hairline bg-elevated/40 flex items-center justify-between">
            <span className="text-[11px] text-ink-secondary">
              {reviewJobs.length} draft(s) ready for final render
            </span>
            <button
              type="button"
              onClick={() => void postQueueControl({ action: 'approveAll' })}
              className="h-7 px-2.5 rounded bg-accent-blue text-white text-[11px] font-medium flex items-center gap-1"
            >
              <Upload className="w-3 h-3" strokeWidth={1.5} />
              Render &amp; Upload Approved Queue
            </button>
          </div>
        ) : null}

        {/* Job List */}
        <div className="flex-1 overflow-y-auto p-3.5 space-y-2">
          {listByTab[tab].map((job) => (
            <div
              key={job.id}
              className="rounded-lg bg-elevated border border-hairline p-2.5 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="text-[12px] font-medium text-ink-primary truncate">
                  {sourceBasename(job.sourcePath)}
                </div>
                <span className="text-[10px] text-ink-muted shrink-0">
                  {styleName(job.styleId)}
                </span>
              </div>
              <div className="text-[11px] text-ink-secondary flex items-center justify-between">
                <span className="truncate">{job.stage}</span>
                <span className="text-[10px] text-ink-muted uppercase">{job.automationMode}</span>
              </div>

              {tab === 'queued' ? (
                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={() => void postJobAction(job.id, 'cancel')}
                    className="h-6 px-2 rounded bg-panel border border-hairline text-[11px] text-ink-secondary hover:text-accent-red"
                  >
                    Cancel
                  </button>
                </div>
              ) : null}

              {tab === 'awaiting_review' ? (
                <div className="flex items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleInspectDraft(job)}
                    className="flex-1 h-7 rounded bg-panel border border-hairline hover:bg-hover text-[11px] font-medium text-ink-primary"
                  >
                    Inspect &amp; Fix Captions
                  </button>
                  <button
                    type="button"
                    onClick={() => void postJobAction(job.id, 'approve')}
                    className="h-7 px-2.5 rounded bg-accent-blue text-white text-[11px] font-medium"
                  >
                    Render
                  </button>
                </div>
              ) : null}

              {tab === 'completed' ? (
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-accent-green flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} /> Ready
                  </span>
                  <div className="flex items-center gap-1.5">
                    {job.driveUrl ? (
                      <>
                        <a
                          href={job.driveUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="h-6 px-2 rounded bg-accent-green/15 text-accent-green text-[11px] font-medium flex items-center gap-1"
                        >
                          <ExternalLink className="w-3 h-3" strokeWidth={1.5} /> Open in Drive
                        </a>
                        <button
                          type="button"
                          onClick={() => copyLink(job.id, job.driveUrl!)}
                          className="h-6 px-2 rounded bg-panel border border-hairline text-[11px] text-ink-primary flex items-center gap-1"
                        >
                          {copiedId === job.id ? (
                            <Check className="w-3 h-3 text-accent-green" strokeWidth={1.5} />
                          ) : (
                            <Copy className="w-3 h-3" strokeWidth={1.5} />
                          )}
                          Copy Link
                        </button>
                      </>
                    ) : job.outputMp4Path ? (
                      <a
                        href={`/api/media/${job.outputMp4Path.split('/').map(encodeURIComponent).join('/')}`}
                        download
                        className="h-6 px-2 rounded bg-panel border border-hairline text-[11px] text-ink-primary flex items-center gap-1"
                      >
                        Download MP4
                      </a>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {tab === 'failed' ? (
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedErrorId(expandedErrorId === job.id ? null : job.id)
                      }
                      className="text-[11px] text-accent-red flex items-center gap-1 hover:underline"
                    >
                      <AlertCircle className="w-3.5 h-3.5" strokeWidth={1.5} />
                      View Error
                    </button>
                    <button
                      type="button"
                      onClick={() => void postJobAction(job.id, 'retry')}
                      className="h-6 px-2.5 rounded bg-panel border border-hairline hover:bg-hover text-[11px] text-ink-primary flex items-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" strokeWidth={1.5} /> Retry
                    </button>
                  </div>
                  {expandedErrorId === job.id && job.errorMessage ? (
                    <pre className="p-2 rounded bg-panel border border-accent-red/30 text-[10px] font-mono text-accent-red whitespace-pre-wrap break-words">
                      {job.errorMessage}
                    </pre>
                  ) : null}
                </div>
              ) : null}
            </div>
          ))}

          {listByTab[tab].length === 0 ? (
            <div className="text-center py-10 text-[12px] text-ink-muted">
              No jobs in this section. Drop videos into{' '}
              <code className="font-mono text-ink-secondary">storage/inbox/&lt;style-slug&gt;/</code>.
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};
