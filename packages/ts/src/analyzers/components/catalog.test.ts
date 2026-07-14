import { describe, expect, it } from 'vitest';
import { buildNodeIndex } from '../../core/node-index.js';
import type { DocumentNode, FigmaFile, FigmaNode } from '../../core/types.js';
import { buildComponentCatalog, parseVariantName } from './catalog.js';

function node(id: string, name: string, type: string, extra: Record<string, unknown> = {}, children?: FigmaNode[]): FigmaNode {
  return { id, name, type, children, ...extra } as unknown as FigmaNode;
}

const file: FigmaFile = {
  name: 'T',
  document: node('0:0', 'Doc', 'DOCUMENT', {}, [
    node('1:0', 'Page', 'CANVAS', {}, [
      node(
        '2:1',
        'Button',
        'COMPONENT_SET',
        {
          componentPropertyDefinitions: {
            Size: { type: 'VARIANT', variantOptions: ['Small', 'Large'] },
            State: { type: 'VARIANT', variantOptions: ['Default', 'Hover'] },
          },
        },
        [
          node('2:2', 'Size=Large, State=Default', 'COMPONENT'),
          node('2:3', 'Property 1=Default', 'COMPONENT'),
          node('2:4', 'Primary Button!!', 'COMPONENT'),
        ],
      ),
      node('2:5', 'Standalone Card', 'COMPONENT'),
    ]),
  ]) as DocumentNode,
  components: {
    '2:2': { key: 'k22', name: 'Size=Large, State=Default', componentSetId: '2:1' },
    '9:9': { key: 'k99', name: 'Size=Small, State=Hover', componentSetId: '9:0' },
  },
  componentSets: {
    '2:1': { key: 'ks21', name: 'Button' },
    '9:0': { key: 'ks90', name: 'Remote Button' },
  },
  styles: {},
};

describe('parseVariantName', () => {
  it('parses comma-separated Prop=Value pairs', () => {
    expect(parseVariantName('Size=Large, State=Default')).toEqual({ Size: 'Large', State: 'Default' });
    expect(parseVariantName('Property 1=Default')).toEqual({ 'Property 1': 'Default' });
  });

  it('rejects malformed names', () => {
    expect(parseVariantName('Primary Button!!')).toBeUndefined();
    expect(parseVariantName('a=b=c')).toBeUndefined();
  });
});

describe('buildComponentCatalog', () => {
  const catalog = buildComponentCatalog(file, buildNodeIndex(file));

  it('yields variant records with parsed props for set members', () => {
    const variant = catalog.components.find((c) => c.id === '2:2')!;
    expect(variant.setId).toBe('2:1');
    expect(variant.variantProps).toEqual({ Size: 'Large', State: 'Default' });
    expect(variant.key).toBe('k22');
    expect(variant.remote).toBe(false);

    const auto = catalog.components.find((c) => c.id === '2:3')!;
    expect(auto.variantProps).toEqual({ 'Property 1': 'Default' });
  });

  it('collects unparseable variant names for the warn finding', () => {
    expect(catalog.unparseableVariantNames).toEqual(['Primary Button!!']);
    const garbage = catalog.components.find((c) => c.id === '2:4')!;
    expect(garbage.variantProps).toBeUndefined();
  });

  it('does not attempt variant parsing for standalone components', () => {
    const standalone = catalog.components.find((c) => c.id === '2:5')!;
    expect(standalone.setId).toBeUndefined();
    expect(standalone.variantProps).toBeUndefined();
    expect(catalog.unparseableVariantNames).not.toContain('Standalone Card');
  });

  it('detects remote components and sets (metadata-only entries)', () => {
    const remote = catalog.components.find((c) => c.id === '9:9')!;
    expect(remote.remote).toBe(true);
    expect(remote.setId).toBe('9:0');
    expect(remote.variantProps).toEqual({ Size: 'Small', State: 'Hover' });
    const remoteSet = catalog.sets.find((s) => s.id === '9:0')!;
    expect(remoteSet.remote).toBe(true);
  });

  it('captures variant axes on in-tree sets', () => {
    const set = catalog.sets.find((s) => s.id === '2:1')!;
    expect(set.variantAxes).toEqual(['Size', 'State']);
    expect(set.remote).toBe(false);
  });
});
