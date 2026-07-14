import type { AnalyzerContext } from '../../core/analyzer.js';
import type { Effect, FigmaNode, TextNode, TypeStyle, VariableAlias } from '../../core/types.js';
import { nodeTypeOf } from '../../core/types.js';
import { walk } from '../../core/walk.js';
import { normalizePaint, rgbaToHex } from './color.js';
import type {
  BindingChannel,
  BindingRef,
  EffectRecord,
  PropertyRecord,
  ResolvedPaint,
  TypographyRecord,
} from './types.js';

function channelForKey(key: string): BindingChannel | undefined {
  const k = key.toLowerCase();
  if (k.includes('fill')) return 'fill';
  if (k.includes('stroke')) return 'stroke';
  if (k.includes('radius')) return 'radius';
  if (k.includes('spacing') || k.includes('padding') || k.includes('gap')) return 'spacing';
  if (k.includes('effect')) return 'effect';
  if (
    k.includes('text') ||
    k.includes('font') ||
    k.includes('characters') ||
    k.includes('lineheight') ||
    k.includes('letterspacing')
  ) {
    return 'text';
  }
  return undefined;
}

export function collectBindings(node: FigmaNode): BindingRef[] {
  const bindings: BindingRef[] = [];
  const seen = new Set<string>();

  const add = (channel: BindingChannel, kind: 'style' | 'variable', ref: string): void => {
    const key = `${channel}:${kind}:${ref}`;
    if (seen.has(key)) return;
    seen.add(key);
    bindings.push({ channel, kind, ref });
  };

  for (const [styleKey, styleId] of Object.entries(node.styles ?? {})) {
    const channel = channelForKey(styleKey);
    if (channel && typeof styleId === 'string') add(channel, 'style', styleId);
  }

  for (const [propKey, aliasOrList] of Object.entries(node.boundVariables ?? {})) {
    const channel = channelForKey(propKey);
    if (!channel) continue;
    const aliases = Array.isArray(aliasOrList) ? aliasOrList : [aliasOrList];
    for (const alias of aliases) {
      const ref = (alias as VariableAlias | undefined)?.id;
      if (typeof ref === 'string') add(channel, 'variable', ref);
    }
  }

  return bindings;
}

function normalizePaints(paints: ReadonlyArray<Parameters<typeof normalizePaint>[0]> | undefined): ResolvedPaint[] {
  const resolved: ResolvedPaint[] = [];
  for (const paint of paints ?? []) {
    const normalized = normalizePaint(paint);
    if (normalized) resolved.push(normalized);
  }
  return resolved;
}

const WEIGHT_WORDS: Array<[RegExp, number]> = [
  [/extra\s*bold|extrabold/i, 800],
  [/semi\s*bold|semibold|demi\s*bold|demibold/i, 600],
  [/bold/i, 700],
  [/medium/i, 500],
  [/extra\s*light|extralight/i, 200],
  [/light/i, 300],
  [/thin/i, 100],
  [/black|heavy/i, 900],
];

/** Infers a numeric weight from a style/font name string (Bold/Semibold/Medium → 700/600/500). */
export function inferWeight(styleName: string | undefined): number {
  if (styleName) {
    for (const [pattern, weight] of WEIGHT_WORDS) {
      if (pattern.test(styleName)) return weight;
    }
  }
  return 400;
}

export function extractTypography(style: TypeStyle | undefined): TypographyRecord | undefined {
  if (!style) return undefined;
  const styleName = style.fontPostScriptName ?? undefined;
  return {
    family: style.fontFamily,
    style: styleName,
    size: style.fontSize,
    weightInferred: style.fontWeight ?? inferWeight(styleName ?? style.fontFamily),
    lineHeightPx: style.lineHeightPx,
    letterSpacing: style.letterSpacing,
    textCase: style.textCase,
    decoration: style.textDecoration,
  };
}

export function extractEffects(effects: Effect[] | undefined): EffectRecord[] {
  const records: EffectRecord[] = [];
  for (const effect of effects ?? []) {
    if (effect.visible === false) continue;
    records.push({
      type: effect.type,
      radius: effect.radius,
      color: effect.color ? { hex: rgbaToHex(effect.color), alpha: effect.color.a } : undefined,
      offset: effect.offset ? { x: effect.offset.x, y: effect.offset.y } : undefined,
    });
  }
  return records;
}

export function extractRecord(node: FigmaNode, ctx: AnalyzerContext): PropertyRecord {
  const padding =
    node.paddingLeft !== undefined ||
    node.paddingRight !== undefined ||
    node.paddingTop !== undefined ||
    node.paddingBottom !== undefined
      ? {
          left: node.paddingLeft ?? 0,
          right: node.paddingRight ?? 0,
          top: node.paddingTop ?? 0,
          bottom: node.paddingBottom ?? 0,
        }
      : undefined;

  return {
    nodeId: node.id,
    nodePath: ctx.index.pathOf(node.id),
    screen: ctx.index.topLevelFrameOf(node.id)?.name,
    type: nodeTypeOf(node),
    fills: normalizePaints(node.fills),
    strokes: normalizePaints(node.strokes),
    cornerRadius: node.cornerRadius,
    layout: {
      mode: node.layoutMode,
      itemSpacing: node.itemSpacing,
      padding,
      sizingH: node.layoutSizingHorizontal,
      sizingV: node.layoutSizingVertical,
      bounds: node.absoluteBoundingBox ?? undefined,
    },
    bindings: collectBindings(node),
    typography: node.type === 'TEXT' ? extractTypography((node as TextNode).style) : undefined,
    effects: extractEffects(node.effects),
  };
}

/**
 * One {@link PropertyRecord} per visible design node (document and canvas
 * levels excluded — they are containers, not design nodes).
 */
export function extractProperties(ctx: AnalyzerContext): PropertyRecord[] {
  const records: PropertyRecord[] = [];
  walk(
    ctx.file.document,
    {
      enter(node) {
        if (node.type === 'DOCUMENT' || node.type === 'CANVAS') return;
        records.push(extractRecord(node, ctx));
      },
    },
    { includeHidden: false },
  );
  return records;
}
