import { EventEmitter } from 'node:events';
import type { BatchJobRecord } from '@/types/timeline';

export interface QueueSnapshotEvent {
  jobs: BatchJobRecord[];
  activeJobId: string | null;
  watcherActive: boolean;
  queuePaused: boolean;
  automationMode: 'full_auto' | 'draft_only';
  timestamp: string;
}

const globalForEvents = globalThis as unknown as {
  __88cutQueueEmitter?: EventEmitter;
};

export function getQueueEmitter(): EventEmitter {
  if (!globalForEvents.__88cutQueueEmitter) {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(50);
    globalForEvents.__88cutQueueEmitter = emitter;
  }
  return globalForEvents.__88cutQueueEmitter;
}

export function broadcastQueueEvent(snapshot: QueueSnapshotEvent): void {
  getQueueEmitter().emit('snapshot', snapshot);
}
