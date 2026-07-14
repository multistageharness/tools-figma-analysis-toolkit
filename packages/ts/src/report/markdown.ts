import type { AnalyzerResult, Finding } from '../core/analyzer.js';
import type { Report } from './report.js';

export interface MarkdownOptions {
  /** Findings rendered per analyzer before truncating with a footer row. */
  maxFindings?: number;
}

function escapeCell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function severityCounts(findings: Finding[]): { info: number; warn: number; fail: number } {
  const counts = { info: 0, warn: 0, fail: 0 };
  for (const f of findings) counts[f.severity] += 1;
  return counts;
}

function renderAnalyzerSection(result: AnalyzerResult, maxFindings: number): string[] {
  const lines: string[] = [];
  lines.push(`## ${result.analyzerId}`);
  lines.push('');
  lines.push(result.summary);
  lines.push('');

  const metricKeys = Object.keys(result.metrics).sort();
  if (metricKeys.length > 0) {
    for (const key of metricKeys) {
      lines.push(`- **${escapeCell(key)}**: ${result.metrics[key]}`);
    }
    lines.push('');
  }

  if (result.findings.length > 0) {
    lines.push('| Severity | Node path | Message |');
    lines.push('| --- | --- | --- |');
    for (const finding of result.findings.slice(0, maxFindings)) {
      lines.push(
        `| ${finding.severity} | ${escapeCell(finding.nodePath ?? finding.nodeId ?? '')} | ${escapeCell(finding.message)} |`,
      );
    }
    const rest = result.findings.length - maxFindings;
    if (rest > 0) {
      lines.push(`| … | … | …${rest} more — see report.json |`);
    }
    lines.push('');
  }

  return lines;
}

/**
 * Human-readable report: H1 with file name + generatedAt, a summary table
 * (analyzer, severity counts, one-line summary), then one H2 section per
 * analyzer with metrics as a list and findings as a table.
 */
export function renderMarkdownReport(report: Report, opts: MarkdownOptions = {}): string {
  const maxFindings = opts.maxFindings ?? 50;
  const results = [...report.results].sort((a, b) =>
    a.analyzerId < b.analyzerId ? -1 : a.analyzerId > b.analyzerId ? 1 : 0,
  );

  const lines: string[] = [];
  lines.push(`# Figma Insight — ${escapeCell(report.meta.fileName)}`);
  lines.push('');
  lines.push(`Generated at ${report.meta.generatedAt} · ${report.meta.pageCount} page(s)`);
  lines.push('');
  lines.push('| Analyzer | Info | Warn | Fail | Summary |');
  lines.push('| --- | ---: | ---: | ---: | --- |');
  for (const result of results) {
    const counts = severityCounts(result.findings);
    lines.push(
      `| ${escapeCell(result.analyzerId)} | ${counts.info} | ${counts.warn} | ${counts.fail} | ${escapeCell(result.summary)} |`,
    );
  }
  lines.push('');

  for (const result of results) {
    lines.push(...renderAnalyzerSection(result, maxFindings));
  }

  return lines.join('\n');
}
