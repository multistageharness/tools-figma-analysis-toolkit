import { describe, expect, it } from 'vitest';
import type { AnalyzerContext, AnalyzerResult } from '../../core/analyzer.js';
import { buildNodeIndex } from '../../core/node-index.js';
import type { DocumentNode, FigmaFile, FigmaNode } from '../../core/types.js';
import type { TextRecord } from '../text-content.js';
import { placeholdersAnalyzer } from './placeholders.js';

function node(id: string, name: string, type: string, extra: Record<string, unknown> = {}, children?: FigmaNode[]): FigmaNode {
  return { id, name, type, children, ...extra } as unknown as FigmaNode;
}

const emptyFile: FigmaFile = {
  name: 'T',
  document: node('0:0', 'Doc', 'DOCUMENT', {}, [node('1:0', 'Page', 'CANVAS', {}, [])]) as DocumentNode,
  components: {},
  componentSets: {},
  styles: {},
};

function textRecord(nodeId: string, characters: string): TextRecord {
  return { nodeId, nodePath: `Page > ${nodeId}`, screen: 'Home', characters };
}

async function run(records: TextRecord[], options: Record<string, unknown> = {}) {
  const priorResults = new Map<string, AnalyzerResult>();
  priorResults.set('text-content', { analyzerId: 'text-content', summary: '', metrics: {}, findings: [], payload: records });
  const ctx: AnalyzerContext = { file: emptyFile, index: buildNodeIndex(emptyFile), options, priorResults };
  return placeholdersAnalyzer.run(ctx);
}

describe('placeholdersAnalyzer', () => {
  it('catches each rule group', async () => {
    const result = await run([
      textRecord('1', 'Lorem ipsum dolor sit amet'),
      textRecord('2', 'TODO: replace this copy'),
      textRecord('3', 'qwerty'),
      textRecord('4', 'Frame 12'),
      textRecord('5', '   '),
      textRecord('6', 'Welcome back'),
    ]);
    expect(result.metrics['content.placeholderCount']).toBe(5);
    const messagesById = new Map(result.findings.map((f) => [f.nodeId, f.message]));
    expect(messagesById.get('1')).toContain('placeholder copy');
    expect(messagesById.get('2')).toContain('placeholder copy');
    expect(messagesById.get('3')).toContain('placeholder copy');
    expect(messagesById.get('4')).toContain('default layer name');
    expect(messagesById.get('5')).toContain('empty text node');
    expect(messagesById.has('6')).toBe(false);
    expect(result.findings.every((f) => f.severity === 'warn')).toBe(true);
    expect(result.findings[0].message).toContain("screen 'Home'");
  });

  it('honors an extended wordlist option', async () => {
    const result = await run([textRecord('1', 'ACME_SAMPLE content here')], {
      placeholderWords: ['ACME_SAMPLE'],
    });
    expect(result.metrics['content.placeholderCount']).toBe(1);
  });

  it('produces zero findings on clean copy', async () => {
    const result = await run([textRecord('1', 'Welcome back'), textRecord('2', 'Save changes')]);
    expect(result.metrics['content.placeholderCount']).toBe(0);
    expect(result.findings).toEqual([]);
  });
});
