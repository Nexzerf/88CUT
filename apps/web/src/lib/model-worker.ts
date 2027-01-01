'use client';

/** Promise-based calls to a worker that holds a model. */

type Reply =
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'error'; id: number; message: string }
  | { type: 'done'; id: number };

export class ModelWorker<Done extends object> {
  private readonly pending = new Map<number, { resolve: (d: Done) => void; reject: (e: Error) => void }>();
  private nextId = 1;
  stopped = false;

  constructor(
    private readonly worker: Worker,
    private readonly onBytes?: (loaded: number, total: number) => void,
  ) {
    worker.onmessage = (ev: MessageEvent<Reply>) => {
      const msg = ev.data;
      if (msg.type === 'progress') {
        this.onBytes?.(msg.loaded, msg.total);
        return;
      }
      const p = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      if (msg.type === 'error') p?.reject(new Error(msg.message));
      else p?.resolve(msg as unknown as Done);
    };
    worker.onerror = (ev) => this.stop(ev.message || 'Model worker stopped unexpectedly');
  }

  call(req: object, move: Transferable[] = []): Promise<Done> {
    if (this.stopped) return Promise.reject(new Error('Model worker was stopped'));
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ ...req, id }, move);
    });
  }

  load(extra: object = {}): Promise<Done> {
    return this.call({ type: 'load', ...extra });
  }

  /** Hands the samples over to the worker; the caller must not use them afterwards. */
  run(pcm: Float32Array): Promise<Done> {
    return this.call({ type: 'run', pcm }, [pcm.buffer as ArrayBuffer]);
  }

  stop(message = 'Model worker was stopped') {
    this.stopped = true;
    for (const p of this.pending.values()) p.reject(new Error(message));
    this.pending.clear();
    this.worker.terminate();
  }
}
