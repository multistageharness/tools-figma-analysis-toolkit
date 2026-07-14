import type { FigmaFile } from './types.js';
import type { NodeIndex } from './node-index.js';

export type Severity = 'info' | 'warn' | 'fail';

export interface Finding {
  severity: Severity;
  nodeId?: string;
  nodePath?: string;
  message: string;
  data?: unknown;
}

export interface AnalyzerResult {
  analyzerId: string;
  summary: string;
  metrics: Record<string, number>;
  findings: Finding[];
  /** Analyzer-specific structured output (inventories, graphs, …). */
  payload?: unknown;
  /** Set when the analyzer crashed; `summary` starts with `crashed:`. */
  error?: string;
}

/**
 * Minimal shape of a variables sidecar JSON (`--variables` flag). The REST
 * file payload does not embed full variable definitions, so token data may
 * arrive as this separate document.
 */
export interface VariableDef {
  id: string;
  name: string;
  resolvedType: 'COLOR' | 'FLOAT' | 'STRING' | 'BOOLEAN' | (string & {});
  valuesByMode: Record<string, unknown>;
}

export interface VariableCollection {
  id: string;
  name: string;
  modes?: Array<{ modeId: string; name: string }>;
  variables: VariableDef[];
}

export interface VariablesSidecar {
  collections: VariableCollection[];
}

export interface AnalyzerContext {
  file: FigmaFile;
  index: NodeIndex;
  variables?: VariablesSidecar;
  options: Record<string, unknown>;
  /** Results of analyzers that already ran this pass, keyed by analyzer id. */
  priorResults: Map<string, AnalyzerResult>;
}

export type AnalyzerCategory =
  | 'inventory'
  | 'system-health'
  | 'layout'
  | 'a11y'
  | 'content'
  | 'composite';

export interface Analyzer {
  id: string;
  title: string;
  category: AnalyzerCategory;
  /** Analyzer ids that must run before this one (their results land in `priorResults`). */
  dependsOn?: string[];
  run(ctx: AnalyzerContext): AnalyzerResult | Promise<AnalyzerResult>;
}
