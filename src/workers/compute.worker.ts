import { traceFieldLines } from '../sim/fieldlines';
import { createInverseSolver } from '../sim/inverse';
import type { FieldLinesRequest, SolveRequest, WorkerRequest, WorkerResponse } from './protocol';

/**
 * Compute worker: field-line tracing and the inverse solver.
 * The solver runs in chunks (16 iterations, then a macrotask yield) so `cancel-solve` messages are handled
 * between chunks and progress streams at most ~30×/s. Field-line requests are simply answered in order.
 */

interface WorkerScope {
  postMessage(message: WorkerResponse): void;
  onmessage: ((ev: MessageEvent<WorkerRequest>) => void) | null;
}

const ctx = self as unknown as WorkerScope;
let activeSolve: { id: number; cancelled: boolean } | null = null;

function post(msg: WorkerResponse): void {
  ctx.postMessage(msg);
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function handleFieldLines(msg: FieldLinesRequest): void {
  try {
    post({ id: msg.id, kind: 'fieldlines', result: traceFieldLines(msg.sources, msg.options) });
  } catch (err) {
    post({ id: msg.id, kind: 'error', message: errorMessage(err) });
  }
}

async function handleSolve(msg: SolveRequest): Promise<void> {
  const state = { id: msg.id, cancelled: false };
  activeSolve = state;
  try {
    const solver = createInverseSolver(msg.targets, msg.options);
    let lastPost = 0;
    while (!solver.done) {
      if (state.cancelled) {
        post({ id: msg.id, kind: 'solve-cancelled', progress: solver.progress() });
        return;
      }
      solver.step(16);
      const now = performance.now();
      if (now - lastPost > 33 || solver.done) {
        post({ id: msg.id, kind: 'solve-progress', progress: solver.progress() });
        lastPost = now;
      }
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    const result = solver.result();
    if (result) post({ id: msg.id, kind: 'solve-done', result });
    else post({ id: msg.id, kind: 'error', message: 'solver finished without a result' });
  } catch (err) {
    post({ id: msg.id, kind: 'error', message: errorMessage(err) });
  } finally {
    if (activeSolve === state) activeSolve = null;
  }
}

ctx.onmessage = (ev: MessageEvent<WorkerRequest>) => {
  const msg = ev.data;
  if (msg.kind === 'cancel-solve') {
    if (activeSolve && activeSolve.id === msg.targetId) activeSolve.cancelled = true;
    return;
  }
  if (msg.kind === 'fieldlines') {
    handleFieldLines(msg);
    return;
  }
  if (msg.kind === 'solve') void handleSolve(msg);
};
