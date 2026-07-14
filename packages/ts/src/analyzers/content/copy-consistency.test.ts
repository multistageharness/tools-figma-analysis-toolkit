import { describe, expect, it } from 'vitest';
import type { AnalyzerContext, AnalyzerResult } from '../../core/analyzer.js';
import { buildNodeIndex } from '../../core/node-index.js';
import type { DocumentNode, FigmaFile, FigmaNode } from '../../core/types.js';
import type { TextRecord } from '../text-content.js';
import { copyConsistencyAnalyzer } from './copy-consistency.js';
import { levenshtein } from './levenshtein.js';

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

function textRecord(nodeId: string, characters: string, screen = 'Home'): TextRecord {
  return { nodeId, nodePath: `${screen} > ${nodeId}`, screen, characters };
}

async function run(records: TextRecord[]) {
  const priorResults = new Map<string, AnalyzerResult>();
  priorResults.set('text-content', { analyzerId: 'text-content', summary: '', metrics: {}, findings: [], payload: records });
  const ctx: AnalyzerContext = { file: emptyFile, index: buildNodeIndex(emptyFile), options: {}, priorResults };
  return copyConsistencyAnalyzer.run(ctx);
}

describe('levenshtein', () => {
  it('computes edit distances', () => {
    expect(levenshtein('', '')).toBe(0);
    expect(levenshtein('sign in', 'sign in')).toBe(0);
    expect(levenshtein('delete', 'details')).toBe(5);
    expect(levenshtein('kitten', 'sitting')).toBe(3);
  });
});

describe('copyConsistencyAnalyzer', () => {
  it('groups Sign in / Log in / Sign In into one finding with 3 forms', async () => {
    const result = await run([
      textRecord('1', 'Sign in', 'Home'),
      textRecord('2', 'Log in', 'Details'),
      textRecord('3', 'Sign In', 'Settings'),
      textRecord('4', 'Cancel', 'Home'),
    ]);
    expect(result.metrics['content.inconsistentLabelGroups']).toBe(1);
    const finding = result.findings[0];
    expect(finding.severity).toBe('warn');
    expect((finding.data as { forms: string[] }).forms).toHaveLength(3);
    expect(finding.message).toContain('"Sign in"');
    expect(finding.message).toContain('"Log in"');
    expect(finding.message).toContain('"Sign In"');
    expect(finding.message).toContain('Details');
  });

  it('never merges Delete and Details (distance > 2)', async () => {
    const result = await run([textRecord('1', 'Delete'), textRecord('2', 'Details')]);
    expect(result.metrics['content.inconsistentLabelGroups']).toBe(0);
  });

  it('excludes long sentences from candidates', async () => {
    const result = await run([
      textRecord('1', 'Sign in to continue to your personalized dashboard'),
      textRecord('2', 'Sign In to continue to your personalized dashboard'),
    ]);
    expect(result.metrics['content.inconsistentLabelGroups']).toBe(0);
  });

  it('groups case-only differences', async () => {
    const result = await run([textRecord('1', 'Get started'), textRecord('2', 'Get Started')]);
    expect(result.metrics['content.inconsistentLabelGroups']).toBe(1);
    expect((result.findings[0].data as { forms: string[] }).forms.sort()).toEqual(['Get Started', 'Get started']);
  });
});
