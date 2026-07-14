import type { Rect } from '../../core/types.js';

export type BindingChannel = 'fill' | 'stroke' | 'text' | 'effect' | 'radius' | 'spacing';

/** A reference from a node to a shared style or variable, per channel. */
export interface BindingRef {
  channel: BindingChannel;
  kind: 'style' | 'variable';
  /** Style id or variable id. */
  ref: string;
}

export type ResolvedPaint =
  | { kind: 'solid'; hex: string; alpha: number }
  | { kind: 'gradient'; stops: Array<{ position: number; hex: string; alpha: number }> }
  | { kind: 'image'; imageRef: string };

export interface TypographyRecord {
  family?: string;
  style?: string;
  size?: number;
  weightInferred: number;
  lineHeightPx?: number;
  letterSpacing?: number;
  textCase?: string;
  decoration?: string;
}

export interface EffectRecord {
  type: string;
  radius?: number;
  color?: { hex: string; alpha: number };
  offset?: { x: number; y: number };
}

export interface LayoutRecord {
  mode?: string;
  itemSpacing?: number;
  padding?: { left: number; right: number; top: number; bottom: number };
  sizingH?: string;
  sizingV?: string;
  bounds?: Rect;
}

/** One normalized record per visible design node. */
export interface PropertyRecord {
  nodeId: string;
  nodePath: string;
  /** Name of the top-level frame ("screen") containing the node, if any. */
  screen?: string;
  type: string;
  fills: ResolvedPaint[];
  strokes: ResolvedPaint[];
  cornerRadius?: number;
  layout: LayoutRecord;
  bindings: BindingRef[];
  typography?: TypographyRecord;
  effects: EffectRecord[];
}
