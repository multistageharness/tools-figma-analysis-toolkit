import { describe, expect, it } from 'vitest';
import type { Finding } from '../core/analyzer.js';
import { renderMarkdownReport } from './markdown.js';
import type { Report } from './report.js';

const GENERATED_AT = '2026-07-06T00:00:00.000Z';

function reportOf(findings: Finding[], summary = 'test summary'): Report {
  return {
    schemaVersion: 1,
    meta: { fileName: 'Sample App', pageCount: 2, generatedAt: GENERATED_AT },
    results: [
      {
        analyzerId: 'demo-analyzer',
        summary,
        metrics: { 'demo.count': findings.length, 'demo.alpha': 1 },
        findings,
      },
    ],
  };
}

describe('renderMarkdownReport', () => {
  it('renders H1, summary table, and per-analyzer sections', () => {
    const md = renderMarkdownReport(
      reportOf([
        { severity: 'warn', nodePath: 'Page 1 > Card', message: 'something odd' },
        { severity: 'fail', nodeId: '1:2', message: 'broken' },
        { severity: 'info', message: 'fyi' },
      ]),
    );
    expect(md).toContain('# Figma Insight — Sample App');
    expect(md).toContain(GENERATED_AT);
    expect(md).toContain('| Analyzer | Info | Warn | Fail | Summary |');
    expect(md).toContain('| demo-analyzer | 1 | 1 | 1 | test summary |');
    expect(md).toContain('## demo-analyzer');
    expect(md).toContain('- **demo.alpha**: 1');
    expect(md).toContain('| warn | Page 1 > Card | something odd |');
    expect(md).toContain('| fail | 1:2 | broken |');
    expect(md).toMatchSnapshot();
  });

  it('truncates findings at maxFindings with a footer row', () => {
    const findings: Finding[] = Array.from({ length: 60 }, (_, i) => ({
      severity: 'warn' as const,
      nodePath: `Page 1 > Node ${i}`,
      message: `finding ${i}`,
    }));
    const md = renderMarkdownReport(reportOf(findings));
    const rows = md.split('\n').filter((l) => l.startsWith('| warn |'));
    expect(rows).toHaveLength(50);
    expect(md).toContain('…10 more — see report.json');
    expect(md).not.toContain('finding 55');
  });

  it('escapes pipes and newlines in cell text', () => {
    const md = renderMarkdownReport(
      reportOf([{ severity: 'info', nodePath: 'Frame | weird', message: 'line one\nline two' }]),
    );
    expect(md).toContain('Frame \\| weird');
    expect(md).toContain('line one line two');
    const findingRow = md.split('\n').find((l) => l.includes('weird'))!;
    // Escaped pipe must not create extra columns: 4 unescaped pipes = 3 cells.
    expect(findingRow.match(/(?<!\\)\|/g)).toHaveLength(4);
  });
});
