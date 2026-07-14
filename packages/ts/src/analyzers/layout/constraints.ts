import type { FigmaNode } from '../../core/types.js';

export type SizingClass = 'fill' | 'hug' | 'fixed';

export interface SizingClassification {
  h: SizingClass;
  v: SizingClass;
}

function fromLayoutSizing(value: string | undefined): SizingClass | undefined {
  switch (value) {
    case 'FILL':
      return 'fill';
    case 'HUG':
      return 'hug';
    case 'FIXED':
      return 'fixed';
    default:
      return undefined;
  }
}

/**
 * Per-axis resize behavior: from `layoutSizingHorizontal/Vertical` when the
 * node participates in auto-layout, else from `constraints`
 * (LEFT_RIGHT/SCALE stretch with the parent → fill-ish, everything else is
 * effectively fixed).
 */
export function classifySizing(node: FigmaNode, parent?: FigmaNode): SizingClassification {
  const inAutoLayout = parent?.layoutMode === 'HORIZONTAL' || parent?.layoutMode === 'VERTICAL';

  let h = fromLayoutSizing(node.layoutSizingHorizontal);
  let v = fromLayoutSizing(node.layoutSizingVertical);

  if (inAutoLayout) {
    // layoutGrow=1 means fill along the parent's primary axis.
    if (node.layoutGrow === 1) {
      if (parent!.layoutMode === 'HORIZONTAL') h = h ?? 'fill';
      else v = v ?? 'fill';
    }
    if (node.layoutAlign === 'STRETCH') {
      if (parent!.layoutMode === 'HORIZONTAL') v = v ?? 'fill';
      else h = h ?? 'fill';
    }
  }

  // Own auto-layout frames: AUTO sizing mode means hug content.
  if (node.layoutMode === 'HORIZONTAL' || node.layoutMode === 'VERTICAL') {
    const primaryHug = node.primaryAxisSizingMode === 'AUTO' ? 'hug' : undefined;
    const counterHug = node.counterAxisSizingMode === 'AUTO' ? 'hug' : undefined;
    if (node.layoutMode === 'HORIZONTAL') {
      h = h ?? primaryHug;
      v = v ?? counterHug;
    } else {
      v = v ?? primaryHug;
      h = h ?? counterHug;
    }
  }

  if (h === undefined) {
    const c = node.constraints?.horizontal;
    h = c === 'LEFT_RIGHT' || c === 'SCALE' ? 'fill' : 'fixed';
  }
  if (v === undefined) {
    const c = node.constraints?.vertical;
    v = c === 'TOP_BOTTOM' || c === 'SCALE' ? 'fill' : 'fixed';
  }

  return { h, v };
}

export interface FragileMix {
  containerId: string;
  textId: string;
  fillSiblingId: string;
}

/**
 * Fragile pattern: inside a horizontal auto-layout row, a fixed-width TEXT
 * sibling next to a fill sibling — the text truncates while the sibling
 * grows.
 */
export function findFragileMixes(container: FigmaNode): FragileMix[] {
  if (container.layoutMode !== 'HORIZONTAL') return [];
  const children = container.children ?? [];
  const mixes: FragileMix[] = [];

  const fillSibling = children.find((c) => classifySizing(c, container).h === 'fill');
  if (!fillSibling) return [];

  for (const child of children) {
    if (child.type !== 'TEXT') continue;
    if (child.id === fillSibling.id) continue;
    if (classifySizing(child, container).h === 'fixed') {
      mixes.push({ containerId: container.id, textId: child.id, fillSiblingId: fillSibling.id });
    }
  }
  return mixes;
}
