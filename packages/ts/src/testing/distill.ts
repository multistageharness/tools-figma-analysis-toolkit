/**
 * Distillation: a real `FigmaFile` in, a small fixture that is safe to commit out.
 *
 * Two jobs, and the tension between them is the whole design:
 *
 * 1. **Scrub human content.** Design copy, layer names, image handles, annotation
 *    labels, and hyperlink URLs never reach git.
 * 2. **Keep analyzer signal.** A fixture where every text node says `"xxx"` and every
 *    layer is called `"node"` would pass the leak test and be useless — half the
 *    analyzers would find nothing to report. So each redaction preserves the property
 *    its consumers actually key on: word/length/case shape for copy, the
 *    default-vs-custom distinction for names, ref identity for duplicate image embeds.
 *
 * Everything else passes through untouched. Geometry, paints, effects, bound variables,
 * style refs, variant tables, and interactions are what the 21 analyzers measure, and
 * they carry no proprietary content.
 *
 * Pure: no `Math.random()`, no `Date.now()`, no dependence on map-iteration order of
 * unordered input. Same file in, byte-identical file out — the committed-fixture
 * strategy depends on it.
 *
 * Intentionally outside the published build (see `corpus.ts`).
 */
import { createHash } from 'node:crypto';
import { DEFAULT_NAME_PATTERN } from '../analyzers/naming.js';
import { nodeTypeOf, type FigmaFile, type FigmaNode } from '../core/types.js';

export const DEFAULT_NODE_BUDGET = 2000;

export interface DistillOptions {
  /** Maximum nodes in the output tree. Defaults to {@link DEFAULT_NODE_BUDGET}. */
  nodeBudget?: number;
}

/**
 * Collapses every letter to `a`/`A` and every digit to `0`, leaving whitespace and
 * punctuation intact: `'Sign in to continue'` → `'Aaaa aa aa aaaaaaaa'`.
 *
 * Word count, per-word length, and casing shape survive — which is what `text-content`
 * (copy inventory), `overflow` (text length vs. box width), and `copy-consistency`
 * (short-label clustering) read. The mapping is deliberately many-to-one and therefore
 * irreversible: a reversible cipher would preserve more signal but would also mean the
 * committed fixtures still *contain* the design copy, which is the one thing this
 * function exists to prevent.
 */
export function redactText(text: string): string {
  return text.replace(/\p{L}|\p{N}/gu, (char) => {
    if (/\p{Nd}/u.test(char)) return '0';
    if (/\p{Lu}/u.test(char)) return 'A';
    return 'a';
  });
}

/**
 * Node names become `<TYPE> <ordinal-among-siblings>` (`FRAME 3`, `TEXT 12`) — except
 * Figma's own auto-generated names (`Frame 427`, `Rectangle 12`), which pass through
 * verbatim.
 *
 * That exception is load-bearing: `namingAnalyzer` exists to *detect* default names via
 * `DEFAULT_NAME_PATTERN`, so redacting them into synthetic look-alikes would erase the
 * exact signal it reports on. The synthetic form is uppercase precisely so it cannot be
 * mistaken for a Figma default by that same pattern (which is capitalized: `Frame 12`).
 */
export function redactName(name: string, type: string, ordinal: number): string {
  if (DEFAULT_NAME_PATTERN.test(name)) return name;
  return `${type} ${ordinal}`;
}

/**
 * Image handles become a stable hash. Identical source refs map to identical surrogates,
 * which is what keeps `assetsAnalyzer`'s duplicate-embed detection firing.
 */
export function redactImageRef(ref: string): string {
  return createHash('sha256').update(ref).digest('hex').slice(0, 40);
}

/** Keeps the scheme and the shape, drops the destination: `https://aaaaaaaa.aaa/aaaa`. */
export function redactUrl(url: string): string {
  const match = /^([a-z][a-z0-9+.-]*:\/\/)(.*)$/i.exec(url);
  return match ? `${match[1]}${redactText(match[2])}` : redactText(url);
}

/**
 * String-valued keys that carry human content wherever they appear in the payload.
 * Applied recursively, so a content field nested in a structure the toolkit does not model
 * yet is still caught rather than silently committed.
 *
 * `label` covers `annotations[].label` — real files carry developer notes there
 * ("Hide if user is logged in"). `url` covers `style.hyperlink.url`, which in the real
 * corpus holds live marketing links.
 */
const TEXT_CONTENT_KEYS = new Set([
  'characters',
  'label',
  'description',
  'suffix',
  'name',
  // Variant values on an INSTANCE (`componentProperties.Size.value` → `'Desktop'`) and the
  // defaults on a COMPONENT_SET. Author-written, and the leak test catches them.
  'value',
  'defaultValue',
]);

/** Author-written enum values: `componentPropertyDefinitions.Size.variantOptions`. */
const STRING_LIST_CONTENT_KEYS = new Set(['variantOptions']);

/**
 * Maps whose *keys* are author-written (`{"Size": {...}, "Property 1": {...}}`).
 *
 * `componentsAnalyzer` reads the keys as `variantAxes` and derives `variantProps` by parsing
 * the component *name* (`'Size=Desktop'`), which redaction already rewrites to `'Aaaa=Aaaaaaa'`
 * — still a parseable `key=value` pair. So shape-redacting these keys and values keeps the
 * analyzer's structural signal while removing the author's words.
 */
const AUTHOR_KEYED_MAPS = new Set(['componentPropertyDefinitions', 'componentProperties']);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Recursively redacts content-bearing fields in any nested value. Never touches `children`. */
function deepRedact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(deepRedact);
  if (value === null || typeof value !== 'object') return value;

  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (key === 'children') continue;

    if (AUTHOR_KEYED_MAPS.has(key) && isPlainObject(val)) {
      const redacted: Record<string, unknown> = {};
      for (const [propName, propValue] of Object.entries(val)) {
        redacted[redactText(propName)] = deepRedact(propValue);
      }
      out[key] = redacted;
      continue;
    }

    if (STRING_LIST_CONTENT_KEYS.has(key) && Array.isArray(val)) {
      out[key] = val.map((entry) => (typeof entry === 'string' ? redactText(entry) : deepRedact(entry)));
      continue;
    }

    if (typeof val === 'string') {
      if (key === 'imageRef') out[key] = redactImageRef(val);
      else if (key === 'url') out[key] = redactUrl(val);
      else if (TEXT_CONTENT_KEYS.has(key)) out[key] = redactText(val);
      else out[key] = val;
      continue;
    }
    out[key] = deepRedact(val);
  }
  return out;
}

/**
 * One node, redacted. `children` are attached by the caller (sampling decides them).
 *
 * Unknown node types are written back out under their real Figma type: the loader maps
 * `SECTION` → `{type: 'UNKNOWN', rawType: 'SECTION'}` in memory, and a fixture that
 * serialized *that* would not be a Figma-shaped payload — re-loading it would map the
 * literal string `UNKNOWN` to unknown and lose `SECTION` for good.
 */
function distillNode(node: FigmaNode, ordinal: number): Record<string, unknown> {
  const type = nodeTypeOf(node);
  const out = deepRedact(node) as Record<string, unknown>;
  out.type = type;
  delete out.rawType;
  out.name = redactName(typeof node.name === 'string' ? node.name : '', type, ordinal);
  return out;
}

interface TreeStats {
  /** Every node, in DFS document order. */
  order: FigmaNode[];
  parentOf: Map<string, string | undefined>;
  typeOf: Map<string, string>;
  /** type → source count. */
  histogram: Map<string, number>;
}

function analyzeTree(root: FigmaNode): TreeStats {
  const order: FigmaNode[] = [];
  const parentOf = new Map<string, string | undefined>();
  const typeOf = new Map<string, string>();
  const histogram = new Map<string, number>();

  const stack: Array<{ node: FigmaNode; parent: string | undefined }> = [{ node: root, parent: undefined }];
  while (stack.length > 0) {
    const { node, parent } = stack.pop()!;
    order.push(node);
    parentOf.set(node.id, parent);
    const type = nodeTypeOf(node);
    typeOf.set(node.id, type);
    histogram.set(type, (histogram.get(type) ?? 0) + 1);
    const children = node.children ?? [];
    for (let i = children.length - 1; i >= 0; i--) stack.push({ node: children[i], parent: node.id });
  }
  return { order, parentOf, typeOf, histogram };
}

/**
 * Picks which nodes survive, by **type quota** — not by subtree size.
 *
 * The obvious approach (hand each subtree a share of the budget proportional to its size)
 * starves deep leaves: the budget decays multiplicatively with depth, so the FRAME chains
 * near the root survive and the TEXT nodes at the bottom are all dropped. Measured on the
 * real corpus it produced a 200-node fixture containing exactly one TEXT node — useless for
 * the content analyzers, and nowhere near the source's type histogram.
 *
 * Instead: keep the first `ceil(scale × count(type))` nodes of each type in document order,
 * then close the selection under ancestors (a node cannot survive without its parents), and
 * binary-search `scale` for the largest selection that still fits the budget. Every type is
 * scaled by the same factor, so the source's proportions carry into the output; every type
 * keeps a floor of one node, so every analyzer that fires on the real file still has
 * something to fire on.
 */
function selectNodes(stats: TreeStats, budget: number): Set<string> {
  const { order, parentOf, typeOf, histogram } = stats;

  const closure = (scale: number): Set<string> => {
    const quota = new Map<string, number>();
    for (const [type, count] of histogram) {
      quota.set(type, Math.max(1, Math.ceil(scale * count)));
    }

    const selected = new Set<string>();
    const taken = new Map<string, number>();
    // Ancestors pulled in by the closure count against their own type's quota. Without this
    // the parent types (FRAME, GROUP) get selected on their own quota *and* dragged in as
    // ancestors of everything else, which over-represents them by ~11 percentage points.
    const keepWithAncestors = (id: string): void => {
      let current: string | undefined = id;
      while (current !== undefined && !selected.has(current)) {
        selected.add(current);
        const type = typeOf.get(current)!;
        taken.set(type, (taken.get(type) ?? 0) + 1);
        current = parentOf.get(current);
      }
    };

    // Document order in, document order out — the selection is deterministic.
    for (const node of order) {
      if (node.type === 'DOCUMENT' || node.type === 'CANVAS') {
        // Pages are never sampled away: a dropped CANVAS is a dropped pagesAnalyzer signal.
        keepWithAncestors(node.id);
        continue;
      }
      if (selected.has(node.id)) continue;
      const type = typeOf.get(node.id)!;
      if ((taken.get(type) ?? 0) >= (quota.get(type) ?? 0)) continue;
      keepWithAncestors(node.id);
    }
    return selected;
  };

  const floor = closure(0);
  if (floor.size >= budget) return floor;
  const everything = closure(1);
  if (everything.size <= budget) return everything;

  let lo = 0;
  let hi = 1;
  let best = floor;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    const candidate = closure(mid);
    if (candidate.size <= budget) {
      best = candidate;
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return best;
}

/** Rebuilds the tree from the selected ids, children in document order. */
function rebuild(node: FigmaNode, selected: Set<string>, ordinal: number): Record<string, unknown> {
  const out = distillNode(node, ordinal);
  const kept: Array<Record<string, unknown>> = [];
  let index = 0;
  for (const child of node.children ?? []) {
    if (!selected.has(child.id)) continue;
    kept.push(rebuild(child, selected, index));
    index += 1;
  }
  if (node.children !== undefined || kept.length > 0) out.children = kept;
  return out;
}

/** File-level metadata maps: keys, links, and `styleType` are structure; names are content. */
function redactMetaMap<T extends object>(map: Record<string, T>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(map).sort()) {
    out[key] = deepRedact(map[key]);
  }
  return out;
}

/**
 * The transform. Pure function over a loaded file; the driver script and every test call
 * this and nothing else.
 */
export function distill(file: FigmaFile, opts: DistillOptions = {}): Record<string, unknown> {
  const stats = analyzeTree(file.document);
  const budget = opts.nodeBudget ?? DEFAULT_NODE_BUDGET;
  const selected = selectNodes(stats, budget);
  const document = rebuild(file.document, selected, 0);

  return {
    name: redactText(file.name),
    // Figma's own metadata, not human content — and what tells a future reader whether the
    // fixture is stale relative to the live document.
    lastModified: file.lastModified,
    version: file.version,
    document,
    components: redactMetaMap(file.components),
    componentSets: redactMetaMap(file.componentSets),
    styles: redactMetaMap(file.styles),
  };
}

/** Counts nodes in a distilled (plain-object) tree. */
export function countNodes(node: Record<string, unknown>): number {
  let total = 1;
  for (const child of (node.children as Array<Record<string, unknown>>) ?? []) {
    total += countNodes(child);
  }
  return total;
}

/** Recursively sorts object keys. Arrays are left alone — their order is semantic. */
function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value === null || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    const entry = (value as Record<string, unknown>)[key];
    if (entry === undefined) continue;
    out[key] = sortKeys(entry);
  }
  return out;
}

/**
 * U+2028/U+2029 are escaped — Figma text nodes contain them and `JSON.stringify` emits them
 * literally, which is valid JSON but breaks some JS consumers. Matches the downloader's own
 * output encoding.
 */
function escapeSeparators(json: string): string {
  return json.replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

/**
 * Deterministic serialization: object keys sorted, **arrays left alone** (`children` is
 * document order, `fills` is the paint stack, `gradientStops` is the gradient — sorting any
 * of them would change what the fixture means). 2-space indent, one trailing newline.
 *
 * Used for the manifest and the goldens; fixtures use {@link stringifyFixture}.
 */
export function stableStringify(value: unknown): string {
  return `${escapeSeparators(JSON.stringify(sortKeys(value), null, 2) ?? 'null')}\n`;
}

/**
 * Fixture serialization: **one line per node** — the node's own fields compact on that line,
 * its `children` indented beneath it, so the tree shape stays visible.
 *
 * Fully pretty-printing real Figma geometry costs ~2 KB/node — mostly indentation and repeated
 * key names, not the values — which against the 200 KB fixture cap forced the node budget down
 * to ~50. One line per node costs ~500 B, so a fixture holds several times the nodes at the same
 * cap, while every field survives (the passthrough allowlist is load-bearing) and a diff still
 * points at the node it changed.
 *
 * `children` is emitted last regardless of key sort, so each line starts with the node's own
 * identity rather than its subtree.
 */
export function stringifyFixture(value: unknown): string {
  const compact = (val: unknown): string => JSON.stringify(sortKeys(val)) ?? 'null';

  const writeNode = (node: Record<string, unknown>, indent: string): string => {
    const { children, ...own } = node;
    const fields = Object.keys(own)
      .filter((key) => own[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${compact(own[key])}`);

    if (!Array.isArray(children)) return `{${fields.join(',')}}`;

    const head = fields.length > 0 ? `{${fields.join(',')},` : '{';
    if (children.length === 0) return `${head}"children":[]}`;

    const inner = `${indent}  `;
    const kids = children
      .map((child) => `${inner}${writeNode(child as Record<string, unknown>, inner)}`)
      .join(',\n');
    return `${head}"children":[\n${kids}\n${indent}]}`;
  };

  const file = value as Record<string, unknown>;
  const lines: string[] = ['{'];
  const keys = Object.keys(file)
    .filter((key) => file[key] !== undefined)
    .sort();
  keys.forEach((key, i) => {
    const comma = i < keys.length - 1 ? ',' : '';
    const rendered =
      key === 'document'
        ? writeNode(file[key] as Record<string, unknown>, '  ')
        : compact(file[key]);
    lines.push(`  ${JSON.stringify(key)}: ${rendered}${comma}`);
  });
  lines.push('}');
  return `${escapeSeparators(lines.join('\n'))}\n`;
}
