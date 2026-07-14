import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Analyzer } from '../core/analyzer.js';
import { AnalyzerRegistry } from '../core/registry.js';
import { nodeCensus } from '../analyzers/node-census.js';
import { runAnalyze } from './run-analyze.js';

const FIXTURE = fileURLToPath(new URL('../../fixtures/sample-file.json', import.meta.url));

const failingAnalyzer: Analyzer = {
  id: 'always-fails',
  title: 'Always Fails',
  category: 'content',
  run() {
    return {
      analyzerId: 'always-fails',
      summary: 'found a blocker',
      metrics: {},
      findings: [{ severity: 'fail', message: 'blocker' }],
    };
  },
};

function outDir(): string {
  return mkdtempSync(join(tmpdir(), 'figma-insight-out-'));
}

describe('runAnalyze', () => {
  it('writes both reports and returns 0 on a clean run', async () => {
    const out = outDir();
    // Restrict to an analyzer with no fail findings — the full default
    // registry legitimately fails the fixture (it contains a WCAG violation).
    const code = await runAnalyze(FIXTURE, {
      out,
      analyzers: ['node-census'],
      now: () => new Date('2026-07-06T00:00:00Z'),
    });
    expect(code).toBe(0);
    expect(existsSync(join(out, 'report.json'))).toBe(true);
    expect(existsSync(join(out, 'report.md'))).toBe(true);
    const parsed = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8'));
    expect(parsed.meta.fileName).toBe('Sample App');
  });

  it('honors --format json (writes only report.json)', async () => {
    const out = outDir();
    await runAnalyze(FIXTURE, { out, format: 'json' });
    expect(existsSync(join(out, 'report.json'))).toBe(true);
    expect(existsSync(join(out, 'report.md'))).toBe(false);
  });

  it('returns 1 when a fail finding exists and failExit is enabled', async () => {
    const registry = new AnalyzerRegistry();
    registry.register(nodeCensus);
    registry.register(failingAnalyzer);
    const code = await runAnalyze(FIXTURE, { out: outDir(), registry });
    expect(code).toBe(1);
  });

  it('returns 1 with the full default registry (the fixture contains a WCAG fail)', async () => {
    const code = await runAnalyze(FIXTURE, { out: outDir() });
    expect(code).toBe(1);
  });

  it('returns 0 for the same run when failExit is disabled', async () => {
    const registry = new AnalyzerRegistry();
    registry.register(failingAnalyzer);
    const code = await runAnalyze(FIXTURE, { out: outDir(), registry, failExit: false });
    expect(code).toBe(0);
  });

  it('runs only the requested analyzers', async () => {
    const out = outDir();
    await runAnalyze(FIXTURE, { out, analyzers: ['node-census'], format: 'json' });
    const parsed = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8'));
    expect(parsed.results.map((r: { analyzerId: string }) => r.analyzerId)).toEqual(['node-census']);
  });
});
