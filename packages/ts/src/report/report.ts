import type { AnalyzerResult } from '../core/analyzer.js';
import type { FigmaFile } from '../core/types.js';

export interface ReportMeta {
  fileName: string;
  lastModified?: string;
  pageCount: number;
  /** ISO timestamp, injected by the caller so rendering stays pure/testable. */
  generatedAt: string;
}

/** The report envelope — treated as the toolkit's public API shape. */
export interface Report {
  schemaVersion: 1;
  meta: ReportMeta;
  results: AnalyzerResult[];
}

export function buildReport(
  file: FigmaFile,
  results: AnalyzerResult[],
  opts: { generatedAt: string },
): Report {
  return {
    schemaVersion: 1,
    meta: {
      fileName: file.name,
      lastModified: file.lastModified,
      pageCount: file.document.children.length,
      generatedAt: opts.generatedAt,
    },
    results,
  };
}
