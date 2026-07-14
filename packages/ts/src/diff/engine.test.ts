import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadFigmaFile } from '../core/loader.js';
import type { DocumentNode, FigmaFile, FigmaNode } from '../core/types.js';
import { diffFiles } from './engine.js';

const FIXTURE_V1 = fileURLToPath(new URL('../../fixtures/sample-file.json', import.meta.url));
const FIXTURE_V2 = fileURLToPath(new URL('../../fixtures/sample-file-v2.json', import.meta.url));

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

describe('diffFiles', () => {
  it('detects exactly added / removed / recolored nodes on the fixture pair', () => {
    const diff = diffFiles(loadFigmaFile(FIXTURE_V1), loadFigmaFile(FIXTURE_V2));
    expect(diff.added.map((c) => c.nodeId).sort()).toEqual(['3:6', '3:7']);
    expect(diff.removed.map((c) => c.nodeId)).toEqual(['3:5']);
    expect(diff.modified).toHaveLength(1);
    expect(diff.modified[0]).toMatchObject({ nodeId: '2:2', changedChannels: ['fill'] });
    expect(diff.componentApiChanges).toEqual([]);
  });

  it('ignores sub-tolerance position jitter (0.3px)', () => {
    const oldFile = fileOf([node('1:1', 'A', 'FRAME', { absoluteBoundingBox: { x: 0, y: 0, width: 100, height: 50 } })]);
    const newFile = fileOf([node('1:1', 'A', 'FRAME', { absoluteBoundingBox: { x: 0.3, y: 0.2, width: 100, height: 50 } })]);
    const diff = diffFiles(oldFile, newFile);
    expect(diff.modified).toEqual([]);
  });

  it('flags super-tolerance moves as bounds changes', () => {
    const oldFile = fileOf([node('1:1', 'A', 'FRAME', { absoluteBoundingBox: { x: 0, y: 0, width: 100, height: 50 } })]);
    const newFile = fileOf([node('1:1', 'A', 'FRAME', { absoluteBoundingBox: { x: 10, y: 0, width: 100, height: 50 } })]);
    const diff = diffFiles(oldFile, newFile);
    expect(diff.modified[0].changedChannels).toEqual(['bounds']);
  });

  it('reports a same-position prop remove+add pair as a rename', () => {
    const setOf = (members: FigmaNode[]) => [node('2:0', 'Button', 'COMPONENT_SET', {}, members)];
    const oldFile = fileOf(setOf([node('2:1', 'Size=Large, State=Default', 'COMPONENT'), node('2:2', 'Size=Small, State=Hover', 'COMPONENT')]));
    const newFile = fileOf(setOf([node('2:1', 'Scale=Large, State=Default', 'COMPONENT'), node('2:2', 'Scale=Small, State=Hover', 'COMPONENT')]));
    const diff = diffFiles(oldFile, newFile);
    const renames = diff.componentApiChanges.filter((c) => c.kind === 'prop-renamed');
    expect(renames).toHaveLength(1);
    expect(renames[0]).toMatchObject({ from: 'Size', to: 'Scale' });
    expect(diff.componentApiChanges.filter((c) => c.kind === 'prop-removed')).toEqual([]);
  });

  it('reports variant value additions and removals per prop', () => {
    const setOf = (members: FigmaNode[]) => [node('2:0', 'Button', 'COMPONENT_SET', {}, members)];
    const oldFile = fileOf(setOf([node('2:1', 'State=Default', 'COMPONENT'), node('2:2', 'State=Hover', 'COMPONENT')]));
    const newFile = fileOf(setOf([node('2:1', 'State=Default', 'COMPONENT'), node('2:3', 'State=Disabled', 'COMPONENT')]));
    const diff = diffFiles(oldFile, newFile);
    const removed = diff.componentApiChanges.find((c) => c.kind === 'value-removed')!;
    expect(removed.values).toEqual(['Hover']);
    const added = diff.componentApiChanges.find((c) => c.kind === 'value-added')!;
    expect(added.values).toEqual(['Disabled']);
  });
});
