/**
 * Fixture tier — the CLI pipeline end to end against a real file.
 *
 * One representative fixture rather than all ten: the analyzer-level coverage is already
 * exhaustive, and running the full registry ten more times through the CLI buys little for the
 * wall-clock cost.
 *
 * What is new here is that the data actually triggers the contracts. `--no-fail-exit` has never
 * been exercised against a file with real `fail` findings, because the synthetic fixture's failures
 * are hand-placed; a real design fails WCAG on its own.
 */
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateWeights } from '../analyzers/score/index.js';
import { buildDefaultRegistry, runAnalyze, runScore } from '../cli/run-analyze.js';
import type { Report } from '../report/report.js';
import { loadRealFixture, realFixtureKeys } from '../testing/fixtures.js';
import { realFixturePath } from '../testing/corpus.js';

const KEY = realFixtureKeys()[0];
const FIXTURE = realFixturePath(KEY);

function outDir(): string {
  return mkdtempSync(join(tmpdir(), 'figma-insight-real-'));
}

function readReport(dir: string): Report {
  return JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8')) as Report;
}

function failingsIn(report: Report) {
  return report.results.flatMap((r) => r.findings.filter((f) => f.severity === 'fail'));
}

/**
 * Not every real file fails: 4 of the 10 carry `fail` findings (all WCAG contrast), 6 are clean at
 * that severity. So the exit-code contract is exercised from *both* sides, with the fixture chosen
 * by what it actually contains rather than by an assumption that real data always fails.
 */
async function findFixture(wantFailings: boolean): Promise<string> {
  for (const key of realFixtureKeys()) {
    const out = outDir();
    await runAnalyze(realFixturePath(key), { out, format: 'json', failExit: false });
    if (failingsIn(readReport(out)).length > 0 === wantFailings) return key;
  }
  throw new Error(`no fixture ${wantFailings ? 'with' : 'without'} fail findings`);
}

describe('analyze over a real fixture', () => {
  it('exits 1 on a fixture that really does have fail findings', async () => {
    const key = await findFixture(true);
    const out = outDir();
    const code = await runAnalyze(realFixturePath(key), { out, now: () => new Date('2026-07-14T00:00:00Z') });

    expect(existsSync(join(out, 'report.json'))).toBe(true);
    expect(existsSync(join(out, 'report.md'))).toBe(true);

    // Assert *why* the code is 1, so the test explains itself rather than pinning a number.
    const report = readReport(out);
    expect(failingsIn(report).length).toBeGreaterThan(0);
    expect(code).toBe(1);
    expect(report.meta.fileName).toBe(loadRealFixture(key).name);
  });

  it('exits 0 on a real fixture with no fail findings', async () => {
    const key = await findFixture(false);
    const out = outDir();
    const code = await runAnalyze(realFixturePath(key), { out });

    expect(failingsIn(readReport(out))).toEqual([]);
    expect(code).toBe(0);
  });

  it('honors --no-fail-exit: exit 0, reports still written, findings still reported', async () => {
    const key = await findFixture(true);
    const out = outDir();
    const code = await runAnalyze(realFixturePath(key), { out, failExit: false });

    expect(code).toBe(0);
    expect(existsSync(join(out, 'report.md'))).toBe(true);
    // The flag suppresses the exit code, not the analysis — the findings are still in the report.
    expect(failingsIn(readReport(out)).length).toBeGreaterThan(0);
  });
});

describe('format and analyzer-subset flags', () => {
  it("format 'json' writes only report.json; 'md' writes only report.md", async () => {
    const jsonOut = outDir();
    await runAnalyze(FIXTURE, { out: jsonOut, format: 'json', failExit: false });
    expect(existsSync(join(jsonOut, 'report.json'))).toBe(true);
    expect(existsSync(join(jsonOut, 'report.md'))).toBe(false);

    const mdOut = outDir();
    await runAnalyze(FIXTURE, { out: mdOut, format: 'md', failExit: false });
    expect(existsSync(join(mdOut, 'report.md'))).toBe(true);
    expect(existsSync(join(mdOut, 'report.json'))).toBe(false);
  });

  it('requesting one analyzer pulls in its transitive dependencies', async () => {
    const out = outDir();
    await runAnalyze(FIXTURE, { out, format: 'json', analyzers: ['contrast'], failExit: false });

    const ids = readReport(out).results.map((r) => r.analyzerId);
    expect(ids).toContain('contrast');
    // `contrast` depends on `properties`; asking for the former must run the latter.
    expect(ids).toContain('properties');
  });

  it('requesting the composite pulls in its whole transitive dependency closure', async () => {
    const out = outDir();
    await runAnalyze(FIXTURE, { out, format: 'json', analyzers: ['dev-readiness'], failExit: false });
    const ids = readReport(out).results.map((r) => r.analyzerId).sort();

    // The closure computed from the registry's own `dependsOn` edges — 15 of the 21 analyzers, not
    // all of them (`assets`, `pages`, `flows`, `spacing`, `overflow`, and `color-only` feed no
    // score category). Deriving the expectation rather than hard-coding "everything" is what makes
    // this a check of the topo-sort instead of a restatement of it.
    const registry = buildDefaultRegistry();
    const dependsOn = new Map(registry.list().map((a) => [a.id, a.dependsOn ?? []]));
    const expected = new Set<string>();
    const visit = (id: string): void => {
      if (expected.has(id)) return;
      expected.add(id);
      for (const dep of dependsOn.get(id) ?? []) visit(dep);
    };
    visit('dev-readiness');

    expect(ids).toEqual([...expected].sort());
    // A wide fan-in is the point of the check — a composite over two analyzers would prove little.
    expect(expected.size).toBeGreaterThan(10);
    expect(expected.size).toBeLessThan(registry.list().length);
  });

  it('an unknown analyzer id is rejected against the registry', () => {
    // The CLI's `process.exit(2)` lives in `cli/index.ts`, not in `runAnalyze()`. Assert the check
    // at the level the code actually implements it rather than pretending runAnalyze returns 2.
    const valid = buildDefaultRegistry()
      .list()
      .map((a) => a.id);
    const requested = ['contrast', 'not-an-analyzer'];
    const unknown = requested.filter((id) => !valid.includes(id));

    expect(unknown).toEqual(['not-an-analyzer']);
  });

  it('runAll throws on an unknown analyzer id rather than silently skipping it', async () => {
    await expect(runAnalyze(FIXTURE, { out: outDir(), analyzers: ['not-an-analyzer'] })).rejects.toThrow(
      /unknown analyzer id/,
    );
  });
});

describe('score with a weights override', () => {
  it('skewed weights produce a different composite than the default', async () => {
    const baselineOut = outDir();
    await runScore(FIXTURE, { out: baselineOut, format: 'json', failExit: false });
    const baseline = scoreOf(readReport(baselineOut));

    // Pile the weight onto a11y, which this real file scores far from 100 on — so the composite
    // genuinely has to move. On a synthetic fixture this assertion could pass vacuously.
    const skewed = { 'a11y-size': 0.5, contrast: 0.3, tokens: 0.05, naming: 0.05, layout: 0.04, reuse: 0.03, variants: 0.02, content: 0.01 };
    expect(validateWeights(skewed), 'the skewed weight table is itself invalid').toBeUndefined();

    const skewedOut = outDir();
    await runScore(FIXTURE, {
      out: skewedOut,
      format: 'json',
      failExit: false,
      analyzerOptions: { scoreWeights: skewed },
    });
    const skewedScore = scoreOf(readReport(skewedOut));

    expect(skewedScore).not.toBe(baseline);
  });

  it('rejects weights that do not sum to 1.0, naming the sum', () => {
    const problem = validateWeights({ 'a11y-size': 0.5, layout: 0.4 });
    expect(problem).toBeTruthy();
    expect(problem).toMatch(/0\.9|sum/i);
  });

  it('rejects an unknown category key', () => {
    const problem = validateWeights({ 'not-a-category': 1 });
    expect(problem).toBeTruthy();
  });
});

function scoreOf(report: Report): number {
  const result = report.results.find((r) => r.analyzerId === 'dev-readiness')!;
  return (result.payload as { overall: number }).overall;
}
