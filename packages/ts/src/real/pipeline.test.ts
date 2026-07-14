/**
 * Fixture tier — the report envelope and both renderers over real Figma shapes.
 *
 * The JSON report envelope is the toolkit's public API shape (`.Agent.md` says `schemaVersion`
 * must be bumped on a breaking change), and until now it was only ever rendered from synthetic
 * fixtures whose analyzer results are small and regular. Real results — hundreds of findings,
 * deeply nested payloads, surrogate names — are the honest test of the renderers.
 *
 * Structural assertions, not snapshots: a snapshot of ten real reports would be enormous and would
 * flap on every analyzer tweak.
 */
import { describe, expect, it } from 'vitest';
import { buildNodeIndex } from '../core/node-index.js';
import { AnalyzerRegistry } from '../core/registry.js';
import { buildDefaultRegistry } from '../cli/run-analyze.js';
import { renderJsonReport } from '../report/json.js';
import { renderMarkdownReport } from '../report/markdown.js';
import { buildReport, type Report } from '../report/report.js';
import type { AnalyzerContext } from '../core/analyzer.js';
import { loadRealFixture, realFixtureKeys } from '../testing/fixtures.js';

const keys = realFixtureKeys();
const GENERATED_AT = '2026-07-14T00:00:00.000Z';

async function reportFor(key: string): Promise<Report> {
  const file = loadRealFixture(key);
  const registry: AnalyzerRegistry = buildDefaultRegistry();
  const ctx: AnalyzerContext = {
    file,
    index: buildNodeIndex(file),
    options: {},
    priorResults: new Map(),
  };
  const results = await registry.runAll(ctx);
  return buildReport(file, results, { generatedAt: GENERATED_AT });
}

describe('the JSON report envelope over real fixtures', () => {
  it.each(keys)('%s — round-trips through JSON.parse with the expected envelope', async (key) => {
    const report = await reportFor(key);
    const json = renderJsonReport(report);

    const parsed = JSON.parse(json) as Report;
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.meta.fileName).toBe(loadRealFixture(key).name);
    expect(parsed.meta.generatedAt).toBe(GENERATED_AT);
    expect(parsed.meta.pageCount).toBeGreaterThan(0);

    // One entry per registered analyzer, none dropped by serialization.
    const registered = buildDefaultRegistry()
      .list()
      .map((analyzer) => analyzer.id)
      .sort();
    expect(parsed.results.map((r) => r.analyzerId).sort()).toEqual(registered);
  });

  it.each(keys)('%s — every payload survives serialization, however deep', async (key) => {
    const report = await reportFor(key);

    // The instance graph and the flow graph are the two payloads most at risk of a circular
    // reference — a node holding a parent pointer would throw here rather than in production.
    expect(() => JSON.stringify(report)).not.toThrow();

    const parsed = JSON.parse(renderJsonReport(report)) as Report;
    for (const result of parsed.results) {
      const original = report.results.find((r) => r.analyzerId === result.analyzerId)!;
      if (original.payload === undefined) continue;
      expect(result.payload, `${key}: ${result.analyzerId} lost its payload in serialization`).toBeDefined();
      expect(result.payload).toEqual(JSON.parse(JSON.stringify(original.payload)));
    }
  });
});

describe('the Markdown renderer over real fixtures', () => {
  it.each(keys)('%s — renders every analyzer without template holes', async (key) => {
    const report = await reportFor(key);
    const markdown = renderMarkdownReport(report);

    expect(markdown.length).toBeGreaterThan(0);
    for (const result of report.results) {
      expect(markdown, `${key}: no section for '${result.analyzerId}'`).toContain(result.analyzerId);
    }

    // The two classic template-interpolation failures, and both only show up when a payload has a
    // shape the template did not anticipate — which is exactly what real data supplies.
    expect(markdown, `${key}: rendered markdown contains 'undefined'`).not.toContain('undefined');
    expect(markdown, `${key}: rendered markdown contains '[object Object]'`).not.toContain('[object Object]');
  });
});
