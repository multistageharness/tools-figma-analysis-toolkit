import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { nodeCensus } from '../analyzers/node-census.js';
import { loadFigmaFile } from '../core/loader.js';
import { buildNodeIndex } from '../core/node-index.js';
import { AnalyzerRegistry } from '../core/registry.js';
import { renderJsonReport } from './json.js';
import { buildReport, type Report } from './report.js';

const FIXTURE = fileURLToPath(new URL('../../fixtures/sample-file.json', import.meta.url));
const GENERATED_AT = '2026-07-06T00:00:00.000Z';

async function censusReport(): Promise<Report> {
  const file = loadFigmaFile(FIXTURE);
  const registry = new AnalyzerRegistry();
  registry.register(nodeCensus);
  const results = await registry.runAll({
    file,
    index: buildNodeIndex(file),
    options: {},
    priorResults: new Map(),
  });
  return buildReport(file, results, { generatedAt: GENERATED_AT });
}

describe('renderJsonReport', () => {
  it('is byte-identical across two runs over the same input', async () => {
    const first = renderJsonReport(await censusReport());
    const second = renderJsonReport(await censusReport());
    expect(first).toBe(second);
    expect(first).toMatchSnapshot();
  });

  it('round-trips through JSON.parse', async () => {
    const report = await censusReport();
    const parsed = JSON.parse(renderJsonReport(report)) as Report;
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.meta.fileName).toBe('Sample App');
    expect(parsed.meta.pageCount).toBe(2);
    expect(parsed.meta.generatedAt).toBe(GENERATED_AT);
    expect(parsed.results).toHaveLength(1);
    expect(parsed.results[0].metrics['census.total']).toBe(25);
  });

  it('sorts results by analyzerId and metric keys alphabetically', () => {
    const report: Report = {
      schemaVersion: 1,
      meta: { fileName: 'x', pageCount: 0, generatedAt: GENERATED_AT },
      results: [
        { analyzerId: 'zeta', summary: 'z', metrics: { b: 2, a: 1 }, findings: [] },
        { analyzerId: 'alpha', summary: 'a', metrics: {}, findings: [] },
      ],
    };
    const out = renderJsonReport(report);
    const parsed = JSON.parse(out) as Report;
    expect(parsed.results.map((r) => r.analyzerId)).toEqual(['alpha', 'zeta']);
    expect(Object.keys(parsed.results[1].metrics)).toEqual(['a', 'b']);
    expect(out.indexOf('"alpha"')).toBeLessThan(out.indexOf('"zeta"'));
  });
});
