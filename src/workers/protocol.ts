import type { FieldLineOptions, FieldLineSet } from '../sim/fieldlines';
import type { SolveOptions, SolveProgress, SolveResult, TargetSample } from '../sim/inverse';
import type { Source } from '../sim/sources';
import type { SliceOptions, SliceResult } from '../sim/slice';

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

export interface SliceRequest {
  id: number;
  kind: 'slice';
  sources: Source[];
  options: SliceOptions;
}

export type WorkerRequest = FieldLinesRequest | SolveRequest | CancelSolveRequest | SliceRequest;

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

export interface SliceResponse {
  id: number;
  kind: 'slice';
  result: SliceResult;
  /** RGBA pixels (row-major, row 0 = top of the 2D view) built from result.magnitudes with the colour map. */
  rgba: Uint8ClampedArray;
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
  | SliceResponse
  | ErrorResponse;
