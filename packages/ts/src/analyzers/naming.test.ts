import { describe, expect, it } from 'vitest';
import type { AnalyzerContext } from '../core/analyzer.js';
import { buildNodeIndex } from '../core/node-index.js';
import { AnalyzerRegistry } from '../core/registry.js';
import type { DocumentNode, FigmaFile, FigmaNode } from '../core/types.js';
import { componentsAnalyzer } from './components/index.js';
import { isSlashPascal, namingAnalyzer } from './naming.js';

function node(id: string, name: string, type: string, extra: Record<string, unknown> = {}, children?: FigmaNode[]): FigmaNode {
  return { id, name, type, children, ...extra } as unknown as FigmaNode;
}

function fileOf(children: FigmaNode[], styles: FigmaFile['styles'] = {}): FigmaFile {
  return {
    name: 'T',
    document: node('0:0', 'Doc', 'DOCUMENT', {}, [node('1:0', 'Page', 'CANVAS', {}, children)]) as DocumentNode,
    components: {},
    componentSets: {},
    styles,
  };
}

async function run(file: FigmaFile, options: Record<string, unknown> = {}) {
  const ctx: AnalyzerContext = { file, index: buildNodeIndex(file), options, priorResults: new Map() };
  const registry = new AnalyzerRegistry();
  registry.register(componentsAnalyzer);
  registry.register(namingAnalyzer);
  const results = await registry.runAll(ctx);
  return results.find((r) => r.analyzerId === 'naming')!;
}

describe('isSlashPascal', () => {
  it('validates PascalCase slash paths', () => {
    expect(isSlashPascal('Button/Primary')).toBe(true);
    expect(isSlashPascal('Header')).toBe(true);
    expect(isSlashPascal('button/primary')).toBe(false);
    expect(isSlashPascal('Button/primary')).toBe(false);
  });
});

describe('namingAnalyzer', () => {
  it('flags default layer names but not intentional ones', async () => {
    const file = fileOf([
      node('1:1', 'Frame 427', 'FRAME', {}, [node('1:2', 'Header', 'FRAME'), node('1:3', 'Rectangle 12', 'RECTANGLE')]),
    ]);
    const result = await run(file);
    expect(result.metrics['naming.defaultNameCount']).toBe(2);
    const flagged = result.findings.filter((f) => f.message.includes('default layer name')).map((f) => f.nodeId);
    expect(flagged).toEqual(['1:1', '1:3']);
  });

  it('checks component/style names against the default slash-pascal convention', async () => {
    const file = fileOf(
      [node('2:1', 'button/primary', 'COMPONENT'), node('2:2', 'Button/Secondary', 'COMPONENT')],
      { 'S:1': { name: 'Text/Heading', styleType: 'TEXT' } },
    );
    const result = await run(file);
    expect(result.metrics['naming.conventionViolations']).toBe(1);
    // 3 names checked (2 components + 1 style), 1 violation.
    expect(result.metrics['naming.compliance']).toBeCloseTo(1 - 1 / 3, 4);
    const violation = result.findings.find((f) => f.message.includes('violates'))!;
    expect(violation.message).toContain("'button/primary'");
  });

  it('honors a custom regex config', async () => {
    const file = fileOf([node('2:1', 'button/primary', 'COMPONENT'), node('2:2', 'Button/Secondary', 'COMPONENT')]);
    const result = await run(file, { namingConfig: { pattern: /^[a-z/]+$/ } });
    expect(result.metrics['naming.conventionViolations']).toBe(1);
    const violation = result.findings.find((f) => f.message.includes('violates'))!;
    expect(violation.message).toContain("'Button/Secondary'");
  });
});
