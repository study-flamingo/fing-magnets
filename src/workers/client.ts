import type { FieldLineOptions, FieldLineSet } from '../sim/fieldlines';
import type { SolveProgress, SolveResult, TargetSample } from '../sim/inverse';
import type { Source } from '../sim/sources';
import type { SliceOptions, SliceResult } from '../sim/slice';
import type { SolveRequestOptions, WorkerRequest, WorkerResponse } from './protocol';

export interface SliceOutcome {
  result: SliceResult;
  rgba: Uint8ClampedArray;
}

export type SolveOutcome =
  | { status: 'done'; result: SolveResult }
  | { status: 'cancelled'; progress: SolveProgress };

interface Pending {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  onProgress?: (p: SolveProgress) => void;
}

/** Promise-based wrapper around `compute.worker.ts` (lazy worker start, request ids, progress, cancel). */
export class ComputeClient {
  private worker: Worker | null = null;
  private seq = 1;
  private pending = new Map<number, Pending>();

  private ensure(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(new URL('./compute.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (ev: MessageEvent<WorkerResponse>) => this.handle(ev.data);
    w.onerror = (ev: ErrorEvent) => {
      const err = new Error(`Compute worker failed: ${ev.message || 'unknown error'}`);
      for (const [, p] of this.pending) p.reject(err);
      this.pending.clear();
    };
    this.worker = w;
    return w;
  }

  private handle(msg: WorkerResponse): void {
    const p = this.pending.get(msg.id);
    if (!p) return;
    switch (msg.kind) {
      case 'fieldlines':
        this.pending.delete(msg.id);
        p.resolve(msg.result);
        break;
      case 'slice':
        this.pending.delete(msg.id);
        p.resolve({ result: msg.result, rgba: msg.rgba } satisfies SliceOutcome);
        break;
      case 'solve-progress':
        p.onProgress?.(msg.progress);
        break;
      case 'solve-done':
        this.pending.delete(msg.id);
        p.resolve({ status: 'done', result: msg.result } satisfies SolveOutcome);
        break;
      case 'solve-cancelled':
        this.pending.delete(msg.id);
        p.resolve({ status: 'cancelled', progress: msg.progress } satisfies SolveOutcome);
        break;
      case 'error':
        this.pending.delete(msg.id);
        p.reject(new Error(msg.message));
        break;
    }
  }

  fieldLines(sources: Source[], options: FieldLineOptions): Promise<FieldLineSet> {
    const id = this.seq++;
    return new Promise<FieldLineSet>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      const req: WorkerRequest = { id, kind: 'fieldlines', sources, options };
      this.ensure().postMessage(req);
    });
  }

  slice(sources: Source[], options: SliceOptions): Promise<SliceOutcome> {
    const id = this.seq++;
    return new Promise<SliceOutcome>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      const req: WorkerRequest = { id, kind: 'slice', sources, options };
      this.ensure().postMessage(req);
    });
  }

  solve(
    targets: TargetSample[],
    options: SolveRequestOptions,
    onProgress?: (p: SolveProgress) => void,
  ): { id: number; promise: Promise<SolveOutcome> } {
    const id = this.seq++;
    const promise = new Promise<SolveOutcome>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, onProgress });
      const req: WorkerRequest = { id, kind: 'solve', targets, options };
      this.ensure().postMessage(req);
    });
    return { id, promise };
  }

  cancelSolve(targetId: number): void {
    if (!this.worker) return;
    const req: WorkerRequest = { id: this.seq++, kind: 'cancel-solve', targetId };
    this.worker.postMessage(req);
  }
}

/** Shared client (one worker for the whole app). */
export const compute = new ComputeClient();
