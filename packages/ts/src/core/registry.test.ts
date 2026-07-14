import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { nodeCensus } from '../analyzers/node-census.js';
import type { Analyzer, AnalyzerContext, AnalyzerResult } from './analyzer.js';
import { loadFigmaFile } from './loader.js';
import { buildNodeIndex } from './node-index.js';
import { AnalyzerRegistry } from './registry.js';

const FIXTURE = fileURLToPath(new URL('../../fixtures/sample-file.json', import.meta.url));

function ctxOf(): AnalyzerContext {
  const file = loadFigmaFile(FIXTURE);
  return { file, index: buildNodeIndex(file), options: {}, priorResults: new Map() };
}

function stub(id: string, dependsOn: string[] | undefined, onRun: (ctx: AnalyzerContext) => void): Analyzer {
  return {
    id,
    title: id,
    category: 'inventory',
    dependsOn,
    run(ctx): AnalyzerResult {
      onRun(ctx);
      return { analyzerId: id, summary: 'ok', metrics: {}, findings: [] };
    },
  };
}

describe('AnalyzerRegistry', () => {
  it('throws on duplicate id registration', () => {
    const registry = new AnalyzerRegistry();
    registry.register(stub('a', undefined, () => {}));
    expect(() => registry.register(stub('a', undefined, () => {}))).toThrow(/already registered/);
  });

  it('runs analyzers in dependency order and exposes prior results', async () => {
    const order: string[] = [];
    const registry = new AnalyzerRegistry();
    registry.register(
      stub('b', ['a'], (ctx) => {
        order.push('b');
        expect(ctx.priorResults.has('a')).toBe(true);
      }),
    );
    registry.register(stub('a', undefined, () => order.push('a')));
    const results = await registry.runAll(ctxOf());
    expect(order).toEqual(['a', 'b']);
    expect(results.map((r) => r.analyzerId)).toEqual(['a', 'b']);
  });

  it('pulls in transitive dependencies when a subset is requested', async () => {
    const order: string[] = [];
    const registry = new AnalyzerRegistry();
    registry.register(stub('a', undefined, () => order.push('a')));
    registry.register(stub('b', ['a'], () => order.push('b')));
    registry.register(stub('c', undefined, () => order.push('c')));
    await registry.runAll(ctxOf(), ['b']);
    expect(order).toEqual(['a', 'b']);
  });

  it('isolates a crashing analyzer and keeps running', async () => {
    const registry = new AnalyzerRegistry();
    registry.register({
      id: 'boom',
      title: 'Boom',
      category: 'inventory',
      run() {
        throw new Error('kaput');
      },
    });
    const order: string[] = [];
    registry.register(stub('after', undefined, () => order.push('after')));
    const results = await registry.runAll(ctxOf());
    const boom = results.find((r) => r.analyzerId === 'boom')!;
    expect(boom.summary).toBe('crashed: kaput');
    expect(boom.error).toBe('kaput');
    expect(boom.findings).toEqual([]);
    expect(order).toEqual(['after']);
  });

  it('throws on dependency cycles', async () => {
    const registry = new AnalyzerRegistry();
    registry.register(stub('a', ['b'], () => {}));
    registry.register(stub('b', ['a'], () => {}));
    await expect(registry.runAll(ctxOf())).rejects.toThrow(/cycle/);
  });

  it('throws on unknown dependencies and unknown requested ids', async () => {
    const registry = new AnalyzerRegistry();
    registry.register(stub('a', ['ghost'], () => {}));
    await expect(registry.runAll(ctxOf())).rejects.toThrow(/unknown analyzer 'ghost'/);
    await expect(registry.runAll(ctxOf(), ['nope'])).rejects.toThrow(/unknown analyzer id 'nope'/);
  });
});

describe('node-census', () => {
  it('counts nodes per type on the fixture', async () => {
    const registry = new AnalyzerRegistry();
    registry.register(nodeCensus);
    const [result] = await registry.runAll(ctxOf());
    expect(result.metrics['census.total']).toBe(25);
    expect(result.metrics['census.TEXT']).toBe(9);
    expect(result.metrics['census.FRAME']).toBe(4);
    expect(result.metrics['census.INSTANCE']).toBe(2);
    expect(result.metrics['census.COMPONENT']).toBe(2);
    expect(result.metrics['census.COMPONENT_SET']).toBe(1);
    expect(result.metrics['census.ELLIPSE']).toBe(1);
    expect(result.metrics['census.UNKNOWN']).toBeUndefined();
    expect(result.summary).toContain('25 nodes');
  });
});
