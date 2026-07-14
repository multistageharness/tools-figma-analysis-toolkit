import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { AnalyzerContext } from '../core/analyzer.js';
import { loadFigmaFile } from '../core/loader.js';
import { buildNodeIndex } from '../core/node-index.js';
import type { DocumentNode, FigmaFile, FigmaNode } from '../core/types.js';
import { textContentAnalyzer, type TextRecord } from './text-content.js';

const FIXTURE = fileURLToPath(new URL('../../fixtures/sample-file.json', import.meta.url));

function ctxOf(file: FigmaFile): AnalyzerContext {
  return { file, index: buildNodeIndex(file), options: {}, priorResults: new Map() };
}

function node(id: string, name: string, type: string, extra: Record<string, unknown> = {}, children?: FigmaNode[]): FigmaNode {
  return { id, name, type, children, ...extra } as unknown as FigmaNode;
}

describe('textContentAnalyzer', () => {
  it('emits one record per visible TEXT node with screen attribution', async () => {
    const file = loadFigmaFile(FIXTURE);
    const result = await textContentAnalyzer.run(ctxOf(file));
    const records = result.payload as TextRecord[];
    // 9 TEXT nodes in the fixture, one hidden.
    expect(result.metrics['textContent.nodeCount']).toBe(8);
    expect(records).toHaveLength(8);
    expect(records.map((r) => r.nodeId)).not.toContain('1:12');

    const label = records.find((r) => r.nodeId === '1:5')!;
    expect(label.screen).toBe('Home');
    expect(label.characters).toBe('Get started');
    const body = records.find((r) => r.nodeId === '3:2')!;
    expect(body.screen).toBe('Details');

    const title = records.find((r) => r.nodeId === '1:2')!;
    expect(title.styleRef).toBe('S:heading');
    expect(title.boundsWidthPx).toBe(343);

    const total = records.reduce((sum, r) => sum + r.characters.length, 0);
    expect(result.metrics['textContent.totalCharacters']).toBe(total);
    expect(result.metrics['textContent.emptyNodes']).toBe(0);
  });

  it('flags empty or whitespace-only text nodes with an info finding', async () => {
    const file: FigmaFile = {
      name: 'T',
      document: node('0:0', 'Doc', 'DOCUMENT', {}, [
        node('1:0', 'Page', 'CANVAS', {}, [
          node('1:1', 'Screen', 'FRAME', {}, [
            node('1:2', 'Empty', 'TEXT', { characters: '   ' }),
            node('1:3', 'Real', 'TEXT', { characters: 'hello' }),
          ]),
        ]),
      ]) as DocumentNode,
      components: {},
      componentSets: {},
      styles: {},
    };
    const result = await textContentAnalyzer.run(ctxOf(file));
    expect(result.metrics['textContent.emptyNodes']).toBe(1);
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0].severity).toBe('info');
    expect(result.findings[0].nodeId).toBe('1:2');
    expect(result.findings[0].message).toContain('empty or whitespace-only');
  });
});
