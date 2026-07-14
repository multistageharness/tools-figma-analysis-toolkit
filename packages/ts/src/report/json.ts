import type { AnalyzerResult } from '../core/analyzer.js';
import type { Report } from './report.js';

function sortMetrics(metrics: Record<string, number>): Record<string, number> {
  const sorted: Record<string, number> = {};
  for (const key of Object.keys(metrics).sort()) sorted[key] = metrics[key];
  return sorted;
}

/**
 * Serializes the report with results ordered by analyzerId and metric keys
 * sorted, so identical inputs produce byte-identical output.
 */
export function renderJsonReport(report: Report): string {
  const results: AnalyzerResult[] = [...report.results]
    .sort((a, b) => (a.analyzerId < b.analyzerId ? -1 : a.analyzerId > b.analyzerId ? 1 : 0))
    .map((r) => ({ ...r, metrics: sortMetrics(r.metrics) }));

  const stable: Report = { schemaVersion: report.schemaVersion, meta: report.meta, results };
  return JSON.stringify(stable, null, 2) + '\n';
}
