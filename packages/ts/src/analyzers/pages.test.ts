import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { AnalyzerContext } from '../core/analyzer.js';
import { loadFigmaFile } from '../core/loader.js';
import { buildNodeIndex } from '../core/node-index.js';
import type { DocumentNode, FigmaFile, FigmaNode } from '../core/types.js';
import { deviceClassOf, pagesAnalyzer, type PageRecord } from './pages.js';

const FIXTURE = fileURLToPath(new URL('../../fixtures/sample-file.json', import.meta.url));

function node(id: string, name: string, type: string, extra: Record<string, unknown> = {}, children?: FigmaNode[]): FigmaNode {
  return { id, name, type, children, ...extra } as unknown as FigmaNode;
}

function ctxOf(file: FigmaFile): AnalyzerContext {
  return { file, index: buildNodeIndex(file), options: {}, priorResults: new Map() };
}

const frame = (id: string, name: string, width: number) =>
  node(id, name, 'FRAME', { absoluteBoundingBox: { x: 0, y: 0, width, height: 800 } });

describe('deviceClassOf', () => {
  it('classifies 390/768/1440 widths as mobile/tablet/desktop', () => {
    expect(deviceClassOf(390)).toBe('mobile');
    expect(deviceClassOf(768)).toBe('tablet');
    expect(deviceClassOf(1440)).toBe('desktop');
  });
});

describe('pagesAnalyzer', () => {
  it('maps pages and screens with device classes on the fixture', async () => {
    const file = loadFigmaFile(FIXTURE);
    const result = await pagesAnalyzer.run(ctxOf(file));
    const pages = result.payload as PageRecord[];
    expect(result.metrics['pages.count']).toBe(2);
    expect(result.metrics['pages.screenCount']).toBe(2);
    expect(pages[0].screens[0]).toMatchObject({ name: 'Home', deviceClass: 'mobile' });
    expect(pages[1].screens[0]).toMatchObject({ name: 'Details', deviceClass: 'mobile' });
  });

  it('flags stale page names and duplicate frame names, descending into sections', async () => {
    const file: FigmaFile = {
      name: 'T',
      document: node('0:0', 'Doc', 'DOCUMENT', {}, [
        node('1:0', 'Archive v2', 'CANVAS', {}, [
          frame('1:1', 'Login', 390),
          frame('1:2', 'Login', 390),
          node('1:3', 'Section A', 'SECTION', {}, [frame('1:4', 'Checkout', 1440)]),
        ]),
      ]) as DocumentNode,
      components: {},
      componentSets: {},
      styles: {},
    };
    const result = await pagesAnalyzer.run(ctxOf(file));
    const pages = result.payload as PageRecord[];
    expect(pages[0].screens.map((s) => s.name)).toEqual(['Login', 'Login', 'Checkout']);
    expect(result.metrics['pages.staleSignals']).toBe(2);
    const messages = result.findings.map((f) => f.message);
    expect(messages.some((m) => m.includes('looks stale'))).toBe(true);
    expect(messages.some((m) => m.includes("2 top-level frames named 'Login'"))).toBe(true);
  });
});
