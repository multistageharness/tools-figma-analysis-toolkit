import { describe, expect, it } from 'vitest';
import type { DocumentNode, FigmaFile, FigmaNode } from '../core/types.js';
import {
  countNodes,
  distill,
  redactImageRef,
  redactName,
  redactText,
  redactUrl,
  stableStringify,
  stringifyFixture,
} from './distill.js';

function node(
  id: string,
  name: string,
  type: string,
  extra: Record<string, unknown> = {},
  children?: FigmaNode[],
): FigmaNode {
  return { id, name, type, children, ...extra } as unknown as FigmaNode;
}

function fileOf(children: FigmaNode[], extra: Partial<FigmaFile> = {}): FigmaFile {
  return {
    name: 'Acme Checkout',
    document: node('0:0', 'Document', 'DOCUMENT', {}, [
      node('1:0', 'Page 1', 'CANVAS', {}, children),
    ]) as DocumentNode,
    components: {},
    componentSets: {},
    styles: {},
    ...extra,
  };
}

/** Walks a distilled (plain-object) tree. */
function walkOut(root: Record<string, unknown>): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  const stack = [root];
  while (stack.length > 0) {
    const current = stack.pop()!;
    out.push(current);
    for (const child of (current.children as Array<Record<string, unknown>>) ?? []) stack.push(child);
  }
  return out;
}

describe('redactText', () => {
  it('preserves word count, word lengths, and casing while dropping every source word', () => {
    const out = redactText('Sign in to continue');
    expect(out).toBe('Aaaa aa aa aaaaaaaa');
    expect(out.split(' ').map((w) => w.length)).toEqual([4, 2, 2, 8]);
    for (const word of ['Sign', 'sign', 'in', 'continue']) expect(out).not.toContain(word);
  });

  it('keeps the shape of arbitrary strings (20 samples)', () => {
    const samples = [
      'Add to cart',
      'Order #1234 confirmed!',
      'ACME',
      'a',
      '',
      'Hello, world.',
      'Sign up — free',
      '50% off',
      'Log in',
      'Continue with Google',
      'Reset password?',
      'Terms & Conditions',
      'v2.1.0',
      'CHECKOUT',
      'my.email@example.com',
      'Item 1 of 10',
      'Search…',
      'FAQ',
      'Total: $99.99',
      'Next →',
    ];
    for (const sample of samples) {
      const out = redactText(sample);
      expect(out).toHaveLength(sample.length);
      // Word structure and every non-alphanumeric character survive verbatim.
      expect(out.split(/\s+/).map((w) => w.length)).toEqual(sample.split(/\s+/).map((w) => w.length));
      for (let i = 0; i < sample.length; i++) {
        if (!/\p{L}|\p{N}/u.test(sample[i])) expect(out[i]).toBe(sample[i]);
      }
    }
  });

  it('maps digits to 0 and preserves case', () => {
    expect(redactText('Order #1234 OK')).toBe('Aaaaa #0000 AA');
  });
});

describe('redactName', () => {
  it('passes Figma default names through verbatim (the naming analyzer detects exactly those)', () => {
    expect(redactName('Frame 12', 'FRAME', 3)).toBe('Frame 12');
    expect(redactName('Rectangle 4', 'RECTANGLE', 1)).toBe('Rectangle 4');
    expect(redactName('Ellipse 1', 'ELLIPSE', 0)).toBe('Ellipse 1');
  });

  it('rewrites author-given names to a type-derived synthetic name', () => {
    expect(redactName('Checkout CTA', 'FRAME', 3)).toBe('FRAME 3');
  });

  it('never emits a name that the default-name pattern would match', () => {
    // The synthetic form is uppercase; Figma's defaults are capitalized ('Frame 12').
    expect(redactName('Checkout CTA', 'FRAME', 12)).not.toMatch(
      /^(Frame|Group|Rectangle|Ellipse|Line|Vector|Component|Text)\s+\d+$/,
    );
  });
});

describe('redactImageRef', () => {
  it('is stable and collision-free, so duplicate-embed detection still fires', () => {
    expect(redactImageRef('abc')).toBe(redactImageRef('abc'));
    expect(redactImageRef('abc')).not.toBe(redactImageRef('abd'));
    expect(redactImageRef('abc')).not.toBe('abc');
  });
});

describe('redactUrl', () => {
  it('keeps the scheme and drops the destination', () => {
    expect(redactUrl('https://linkedin.com/company/acme')).toBe('https://aaaaaaaa.aaa/aaaaaaa/aaaa');
    expect(redactUrl('https://linkedin.com/company/acme')).not.toContain('linkedin');
  });
});

describe('distill', () => {
  it('redacts TEXT characters while keeping their shape', () => {
    const file = fileOf([node('2:0', 'Headline', 'TEXT', { characters: 'Sign in to continue' })]);
    const out = distill(file);
    const text = walkOut(out.document as Record<string, unknown>).find((n) => n.type === 'TEXT')!;
    expect(text.characters).toBe('Aaaa aa aa aaaaaaaa');
    expect(JSON.stringify(out)).not.toContain('Sign in');
  });

  it('keeps default layer names and rewrites authored ones', () => {
    const file = fileOf([
      node('2:0', 'Frame 12', 'FRAME', {}, []),
      node('2:1', 'Checkout CTA', 'FRAME', {}, []),
    ]);
    const names = walkOut(distill(file).document as Record<string, unknown>).map((n) => n.name);
    expect(names).toContain('Frame 12');
    expect(names).not.toContain('Checkout CTA');
  });

  it('maps a shared imageRef to a shared surrogate (duplicate embeds stay detectable)', () => {
    const paint = (ref: string) => [{ type: 'IMAGE', imageRef: ref }];
    const file = fileOf([
      node('2:0', 'Hero', 'RECTANGLE', { fills: paint('REF-A') }),
      node('2:1', 'Card', 'RECTANGLE', { fills: paint('REF-A') }),
      node('2:2', 'Other', 'RECTANGLE', { fills: paint('REF-B') }),
    ]);
    const rects = walkOut(distill(file).document as Record<string, unknown>).filter((n) => n.type === 'RECTANGLE');
    const refs = rects.map((n) => (n.fills as Array<{ imageRef: string }>)[0].imageRef);
    const bySourceOrder = new Map(rects.map((n) => [n.id as string, (n.fills as Array<{ imageRef: string }>)[0].imageRef]));
    expect(bySourceOrder.get('2:0')).toBe(bySourceOrder.get('2:1'));
    expect(bySourceOrder.get('2:0')).not.toBe(bySourceOrder.get('2:2'));
    for (const ref of refs) expect(ref).not.toBe('REF-A');
  });

  it('passes geometry, paints, layout, bindings, and interactions through untouched', () => {
    const extra = {
      fills: [{ type: 'SOLID', color: { r: 0.1, g: 0.2, b: 0.3, a: 1 }, boundVariables: { color: { type: 'VARIABLE_ALIAS', id: 'V:1' } } }],
      strokes: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 } }],
      strokeWeight: 2,
      effects: [{ type: 'DROP_SHADOW', radius: 4, color: { r: 0, g: 0, b: 0, a: 0.2 } }],
      absoluteBoundingBox: { x: 1, y: 2, width: 100, height: 40 },
      absoluteRenderBounds: { x: 1, y: 2, width: 100, height: 40 },
      constraints: { vertical: 'TOP', horizontal: 'LEFT' },
      cornerRadius: 8,
      layoutMode: 'HORIZONTAL',
      itemSpacing: 12,
      paddingLeft: 16,
      primaryAxisSizingMode: 'AUTO',
      layoutSizingHorizontal: 'HUG',
      layoutGrow: 1,
      styles: { fill: 'S:1' },
      boundVariables: { itemSpacing: { type: 'VARIABLE_ALIAS', id: 'V:2' } },
      exportSettings: [{ format: 'PNG', constraint: { type: 'SCALE', value: 2 } }],
      interactions: [{ trigger: { type: 'ON_CLICK' }, actions: [{ type: 'NODE', destinationId: '9:9' }] }],
      transitionNodeID: '9:9',
    };
    const file = fileOf([node('2:0', 'Button', 'FRAME', extra, [])]);
    const out = walkOut(distill(file).document as Record<string, unknown>).find((n) => n.id === '2:0')!;
    for (const [key, value] of Object.entries(extra)) {
      expect(out[key]).toEqual(value);
    }
  });

  it("preserves a TEXT node's style.fills (text color lives there — easy to drop)", () => {
    const style = { fontSize: 14, fontWeight: 600, fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 } }] };
    const file = fileOf([node('2:0', 'Label', 'TEXT', { characters: 'Hi', style })]);
    const out = walkOut(distill(file).document as Record<string, unknown>).find((n) => n.type === 'TEXT')!;
    expect(out.style).toEqual(style);
  });

  it('writes unknown node types back out under their real Figma type', () => {
    // The loader models SECTION as {type:'UNKNOWN', rawType:'SECTION'}; a fixture must not
    // serialize that, or reloading it would lose SECTION for good.
    const section = { id: '2:0', name: 'Sec', type: 'UNKNOWN', rawType: 'SECTION', children: [] } as unknown as FigmaNode;
    const out = distill(fileOf([section]));
    const distilled = walkOut(out.document as Record<string, unknown>).find((n) => n.id === '2:0')!;
    expect(distilled.type).toBe('SECTION');
    expect(distilled.rawType).toBeUndefined();
  });

  it('redacts annotation labels and hyperlink URLs (real files carry human notes there)', () => {
    const file = fileOf([
      node('2:0', 'Note', 'FRAME', { annotations: [{ label: 'Hide if user is logged in' }] }, []),
      node('2:1', 'Link', 'TEXT', {
        characters: 'Follow us',
        style: { hyperlink: { type: 'URL', url: 'https://linkedin.com/company/acme' } },
      }),
    ]);
    const json = JSON.stringify(distill(file));
    expect(json).not.toContain('logged in');
    expect(json).not.toContain('linkedin');
  });

  it('redacts the file name and the component/style metadata names, keeping keys and links', () => {
    const file = fileOf([], {
      components: { '5:2': { key: 'abc', name: 'Button/Primary', description: 'Main CTA', componentSetId: '5:1' } },
      styles: { 'S:1': { key: 'sk', name: 'Brand/Blue', styleType: 'FILL' } },
    });
    const out = distill(file);
    const component = (out.components as Record<string, Record<string, unknown>>)['5:2'];
    const style = (out.styles as Record<string, Record<string, unknown>>)['S:1'];
    expect(out.name).toBe('Aaaa Aaaaaaaa');
    expect(component.key).toBe('abc');
    expect(component.componentSetId).toBe('5:1');
    expect(component.name).not.toContain('Button');
    expect(style.styleType).toBe('FILL');
    expect(style.name).not.toContain('Brand');
  });
});

describe('distill pruning', () => {
  /** A wide, deep synthetic tree: 5 pages × 20 frames × 10 leaves. */
  function bigFile(): FigmaFile {
    const pages: FigmaNode[] = [];
    for (let p = 0; p < 5; p++) {
      const frames: FigmaNode[] = [];
      for (let f = 0; f < 20; f++) {
        const leaves: FigmaNode[] = [];
        for (let l = 0; l < 10; l++) {
          const type = l % 5 === 0 ? 'TEXT' : l % 5 === 1 ? 'VECTOR' : l % 5 === 2 ? 'RECTANGLE' : l % 5 === 3 ? 'INSTANCE' : 'ELLIPSE';
          leaves.push(
            node(`${p}:${f}:${l}`, `Leaf ${l}`, type, type === 'TEXT' ? { characters: 'Hello there' } : {}),
          );
        }
        frames.push(node(`${p}:${f}`, `Frame ${f}`, 'FRAME', {}, leaves));
      }
      pages.push(node(`page:${p}`, `Page ${p}`, 'CANVAS', {}, frames));
    }
    return {
      name: 'Big',
      document: node('0:0', 'Doc', 'DOCUMENT', {}, pages) as DocumentNode,
      components: {},
      componentSets: {},
      styles: {},
    };
  }

  function histogram(root: Record<string, unknown>): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const n of walkOut(root)) counts[n.type as string] = (counts[n.type as string] ?? 0) + 1;
    return counts;
  }

  it('honors the node budget', () => {
    const out = distill(bigFile(), { nodeBudget: 200 });
    expect(countNodes(out.document as Record<string, unknown>)).toBeLessThanOrEqual(200);
  });

  it('keeps at least one node of every type present in the source', () => {
    const source = bigFile();
    const out = distill(source, { nodeBudget: 200 });
    const counts = histogram(out.document as Record<string, unknown>);
    for (const type of ['DOCUMENT', 'CANVAS', 'FRAME', 'TEXT', 'VECTOR', 'RECTANGLE', 'INSTANCE', 'ELLIPSE']) {
      expect(counts[type] ?? 0).toBeGreaterThanOrEqual(1);
    }
  });

  it('keeps every CANVAS (a dropped page is a dropped pagesAnalyzer signal)', () => {
    const out = distill(bigFile(), { nodeBudget: 60 });
    expect(histogram(out.document as Record<string, unknown>).CANVAS).toBe(5);
  });

  it('keeps the type histogram within 10 percentage points for every type with a >=5% share', () => {
    const source = bigFile();
    const sourceCounts = histogram(distill(source, { nodeBudget: 100_000 }).document as Record<string, unknown>);
    const sourceTotal = Object.values(sourceCounts).reduce((a, b) => a + b, 0);

    const out = distill(source, { nodeBudget: 300 });
    const outCounts = histogram(out.document as Record<string, unknown>);
    const outTotal = Object.values(outCounts).reduce((a, b) => a + b, 0);

    for (const [type, count] of Object.entries(sourceCounts)) {
      const sourceShare = (count / sourceTotal) * 100;
      if (sourceShare < 5) continue;
      const outShare = ((outCounts[type] ?? 0) / outTotal) * 100;
      expect(Math.abs(sourceShare - outShare)).toBeLessThanOrEqual(10);
    }
  });

  it('is deterministic — two runs produce identical output', () => {
    const source = bigFile();
    expect(stringifyFixture(distill(source, { nodeBudget: 300 }))).toBe(
      stringifyFixture(distill(source, { nodeBudget: 300 })),
    );
    // A separately built copy of the same file, to catch a transform that memoizes.
    expect(stringifyFixture(distill(bigFile(), { nodeBudget: 300 }))).toBe(
      stringifyFixture(distill(bigFile(), { nodeBudget: 300 })),
    );
  });

  it('leaves the whole tree intact when it already fits the budget', () => {
    const file = fileOf([node('2:0', 'A', 'FRAME', {}, [node('3:0', 'B', 'TEXT', { characters: 'x' })])]);
    expect(countNodes(distill(file).document as Record<string, unknown>)).toBe(4);
  });
});

describe('serialization', () => {
  it('sorts object keys but never reorders arrays', () => {
    const value = { b: 1, a: [{ z: 1, y: 2 }, { m: 3 }] };
    const json = stableStringify(value);
    expect(json.indexOf('"a"')).toBeLessThan(json.indexOf('"b"'));
    // Array order is semantic (paint stack, gradient stops, children) — it must survive.
    expect(JSON.parse(json).a).toEqual([{ z: 1, y: 2 }, { m: 3 }]);
    expect(json.endsWith('}\n')).toBe(true);
  });

  it('preserves fills / children / gradientStops array order through a fixture round-trip', () => {
    const fills = [
      { type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 } },
      {
        type: 'GRADIENT_LINEAR',
        gradientStops: [
          { position: 0, color: { r: 0, g: 0, b: 0, a: 1 } },
          { position: 0.5, color: { r: 0.5, g: 0.5, b: 0.5, a: 1 } },
          { position: 1, color: { r: 1, g: 1, b: 1, a: 1 } },
        ],
      },
    ];
    const file = fileOf([
      node('2:0', 'A', 'FRAME', { fills }, [
        node('3:0', 'First', 'TEXT', { characters: 'one' }),
        node('3:1', 'Second', 'TEXT', { characters: 'two' }),
      ]),
    ]);
    const parsed = JSON.parse(stringifyFixture(distill(file)));
    const frame = parsed.document.children[0].children[0];
    expect(frame.fills[0].type).toBe('SOLID');
    expect(frame.fills[1].gradientStops.map((s: { position: number }) => s.position)).toEqual([0, 0.5, 1]);
    expect(frame.children.map((c: { id: string }) => c.id)).toEqual(['3:0', '3:1']);
  });

  it('ends with exactly one trailing newline', () => {
    const json = stringifyFixture(distill(fileOf([])));
    expect(json.endsWith('}\n')).toBe(true);
    expect(json.endsWith('}\n\n')).toBe(false);
  });
});
