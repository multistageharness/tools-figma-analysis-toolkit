import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadFigmaFile } from '../core/loader.js';
import type { DocumentNode, FigmaFile, FigmaNode } from '../core/types.js';
import { renderJsonReport } from '../report/json.js';
import { renderMarkdownReport } from '../report/markdown.js';
import { diffFiles } from './engine.js';
import { buildDiffReport } from './report.js';

const FIXTURE_V1 = fileURLToPath(new URL('../../fixtures/sample-file.json', import.meta.url));
const FIXTURE_V2 = fileURLToPath(new URL('../../fixtures/sample-file-v2.json', import.meta.url));
const GENERATED_AT = '2026-07-06T00:00:00.000Z';

function node(id: string, name: string, type: string, extra: Record<string, unknown> = {}, children?: FigmaNode[]): FigmaNode {
  return { id, name, type, children, ...extra } as unknown as FigmaNode;
}

function fileOf(children: FigmaNode[]): FigmaFile {
  return {
    name: 'T',
    document: node('0:0', 'Doc', 'DOCUMENT', {}, [node('1:0', 'Page', 'CANVAS', {}, children)]) as DocumentNode,
    components: {},
    componentSets: {},
    styles: {},
  };
}

describe('buildDiffReport', () => {
  it('marks a prop rename as fail and lists affected screens', () => {
    const setOf = (prop: string) => [
      node('2:0', 'Button', 'COMPONENT_SET', {}, [node('2:1', `${prop}=Large`, 'COMPONENT')]),
      node('1:1', 'Home', 'FRAME', {}, [node('1:2', 'Btn', 'INSTANCE', { componentId: '2:1' })]),
    ];
    const oldFile = fileOf(setOf('Size'));
    const newFile = fileOf(setOf('Scale'));
    const report = buildDiffReport(diffFiles(oldFile, newFile), oldFile, newFile, { generatedAt: GENERATED_AT });
    const components = report.results.find((r) => r.analyzerId === 'diff-components')!;
    const rename = components.findings.find((f) => f.message.includes('renamed'))!;
    expect(rename.severity).toBe('fail');
    expect(rename.message).toContain("'Size' → 'Scale'");
    expect(rename.message).toContain("affects screen(s): Home");
    expect(components.metrics['diff.breaking']).toBe(1);
  });

  it('marks component visual changes as warn with blast radius on the fixture pair', () => {
    const oldFile = loadFigmaFile(FIXTURE_V1);
    const newFile = loadFigmaFile(FIXTURE_V2);
    const report = buildDiffReport(diffFiles(oldFile, newFile), oldFile, newFile, { generatedAt: GENERATED_AT });
    const nodes = report.results.find((r) => r.analyzerId === 'diff-nodes')!;
    const recolor = nodes.findings.find((f) => f.nodeId === '2:2')!;
    expect(recolor.severity).toBe('warn');
    expect(recolor.message).toContain('visual change (fill)');
    expect(recolor.message).toContain('Details');
    expect(recolor.message).toContain('Home');
    expect(nodes.metrics['diff.added']).toBe(2);
    expect(nodes.metrics['diff.removed']).toBe(1);
  });

  it('renders through both existing reporters unchanged', () => {
    const oldFile = loadFigmaFile(FIXTURE_V1);
    const newFile = loadFigmaFile(FIXTURE_V2);
    const report = buildDiffReport(diffFiles(oldFile, newFile), oldFile, newFile, { generatedAt: GENERATED_AT });
    const json = renderJsonReport(report);
    const parsed = JSON.parse(json);
    expect(parsed.results.map((r: { analyzerId: string }) => r.analyzerId)).toEqual(['diff-components', 'diff-nodes']);
    const md = renderMarkdownReport(report);
    expect(md).toContain('## diff-nodes');
    expect(md).toContain('## diff-components');
  });
});
