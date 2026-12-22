import type { FieldLineOptions, FieldLineSet } from '../sim/fieldlines';
import type { SolveOptions, SolveProgress, SolveResult, TargetSample } from '../sim/inverse';
import type { Source } from '../sim/sources';

/** Worker message protocol. Every request carries an id; responses echo it back. */

export type SolveRequestOptions = Omit<SolveOptions, 'onProgress'>;

export interface FieldLinesRequest {
  id: number;
  kind: 'fieldlines';
  sources: Source[];
  options: FieldLineOptions;
}

export interface SolveRequest {
  id: number;
  kind: 'solve';
  targets: TargetSample[];
  options: SolveRequestOptions;
}

export interface CancelSolveRequest {
  id: number;
  kind: 'cancel-solve';
  targetId: number;
}

export type WorkerRequest = FieldLinesRequest | SolveRequest | CancelSolveRequest;

export interface FieldLinesResponse {
  id: number;
  kind: 'fieldlines';
  result: FieldLineSet;
}

export interface SolveProgressResponse {
  id: number;
  kind: 'solve-progress';
  progress: SolveProgress;
}

export interface SolveDoneResponse {
  id: number;
  kind: 'solve-done';
  result: SolveResult;
}

export interface SolveCancelledResponse {
  id: number;
  kind: 'solve-cancelled';
  progress: SolveProgress;
}

export interface ErrorResponse {
  id: number;
  kind: 'error';
  message: string;
}

export type WorkerResponse =
  | FieldLinesResponse
  | SolveProgressResponse
  | SolveDoneResponse
  | SolveCancelledResponse
  | ErrorResponse;
