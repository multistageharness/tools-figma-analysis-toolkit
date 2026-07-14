import { describe, expect, it } from 'vitest';
import type { AnalyzerContext } from '../core/analyzer.js';
import { buildNodeIndex } from '../core/node-index.js';
import { AnalyzerRegistry } from '../core/registry.js';
import type { DocumentNode, FigmaFile, FigmaNode } from '../core/types.js';
import { componentsAnalyzer } from './components/index.js';
import { variantsAnalyzer } from './variants.js';

function node(id: string, name: string, type: string, extra: Record<string, unknown> = {}, children?: FigmaNode[]): FigmaNode {
  return { id, name, type, children, ...extra } as unknown as FigmaNode;
}

function fileWithSet(memberNames: string[]): FigmaFile {
  return {
    name: 'T',
    document: node('0:0', 'Doc', 'DOCUMENT', {}, [
      node('1:0', 'Page', 'CANVAS', {}, [
        node('2:0', 'Button', 'COMPONENT_SET', {}, memberNames.map((name, i) => node(`2:${i + 1}`, name, 'COMPONENT'))),
      ]),
    ]) as DocumentNode,
    components: {},
    componentSets: {},
    styles: {},
  };
}

async function run(file: FigmaFile) {
  const ctx: AnalyzerContext = { file, index: buildNodeIndex(file), options: {}, priorResults: new Map() };
  const registry = new AnalyzerRegistry();
  registry.register(componentsAnalyzer);
  registry.register(variantsAnalyzer);
  const results = await registry.runAll(ctx);
  return results.find((r) => r.analyzerId === 'variants')!;
}

describe('variantsAnalyzer', () => {
  it('flags property-name case drift across members', async () => {
    const result = await run(fileWithSet(['size=Large, State=Default', 'Size=Small, State=Default']));
    expect(result.metrics['variants.inconsistentSets']).toBe(1);
    const drift = result.findings.find((f) => f.message.includes('spelled inconsistently'))!;
    expect(drift.message).toContain('size');
  });

  it('flags members missing a property other members define', async () => {
    const result = await run(fileWithSet(['Size=Large, State=Default', 'State=Hover']));
    const missing = result.findings.find((f) => f.message.includes("missing property 'Size'"))!;
    expect(missing.message).toContain("'State=Hover'");
    expect(result.metrics['variants.inconsistentSets']).toBe(1);
  });

  it('reports missing interaction states as info', async () => {
    const result = await run(fileWithSet(['State=Default', 'State=Hover']));
    const missing = result.findings.find((f) => f.severity === 'info')!;
    expect(missing.message).toContain("'Disabled'");
    expect(result.metrics['variants.missingStates']).toBe(1);
  });

  it('produces nothing for a clean, complete set', async () => {
    const result = await run(
      fileWithSet(['State=Default, Size=Large', 'State=Hover, Size=Large', 'State=Disabled, Size=Large']),
    );
    expect(result.findings).toEqual([]);
    expect(result.metrics['variants.inconsistentSets']).toBe(0);
    expect(result.metrics['variants.missingStates']).toBe(0);
    expect(result.metrics['variants.setCount']).toBe(1);
  });
});
