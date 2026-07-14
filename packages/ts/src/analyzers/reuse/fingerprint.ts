import type { NodeIndex } from '../../core/node-index.js';
import type { FigmaFile, FigmaNode } from '../../core/types.js';
import { nodeTypeOf } from '../../core/types.js';
import { walk } from '../../core/walk.js';
import type { PropertyRecord } from '../properties/types.js';

/**
 * Container types are normalized to FRAME so a detached copy (FRAME) can
 * match the COMPONENT it was rebuilt from.
 */
function structuralType(node: FigmaNode): string {
  const type = nodeTypeOf(node);
  return type === 'COMPONENT' || type === 'INSTANCE' ? 'FRAME' : type;
}

/**
 * Structural hash of a node: type + sorted child-type multiset per level,
 * down to `depth` levels. Names and ids are deliberately excluded.
 */
export function fingerprint(node: FigmaNode, depth = 3): string {
  if (depth <= 0 || !node.children || node.children.length === 0) {
    return structuralType(node);
  }
  const childPrints = node.children
    .map((child) => fingerprint(child, depth - 1))
    .sort()
    .join(',');
  return `${structuralType(node)}[${childPrints}]`;
}

export interface LookalikeMatch {
  candidateId: string;
  candidatePath: string;
  componentId: string;
  componentName: string;
  /** Property channels whose values differ from the component (detached drift). */
  driftedChannels: string[];
}

function propertySignature(record: PropertyRecord | undefined): Record<string, string> {
  if (!record) return {};
  return {
    fill: JSON.stringify(record.fills),
    stroke: JSON.stringify(record.strokes),
    radius: JSON.stringify(record.cornerRadius ?? null),
    spacing: JSON.stringify([record.layout.itemSpacing ?? null, record.layout.padding ?? null]),
    effect: JSON.stringify(record.effects),
    text: JSON.stringify(record.typography ?? null),
  };
}

function driftBetween(a: PropertyRecord | undefined, b: PropertyRecord | undefined): string[] {
  const sigA = propertySignature(a);
  const sigB = propertySignature(b);
  return Object.keys(sigA).filter((channel) => sigA[channel] !== sigB[channel]);
}

/**
 * Finds non-instance FRAME/GROUP nodes that structurally match a COMPONENT
 * subtree — hand-rebuilt copies the instance count never sees.
 */
export function findLookalikes(
  file: FigmaFile,
  index: NodeIndex,
  propertyRecords: PropertyRecord[],
  depth = 3,
): LookalikeMatch[] {
  const recordsById = new Map(propertyRecords.map((r) => [r.nodeId, r]));

  // Index component fingerprints (skip empty components — trivially matchable).
  const componentPrints = new Map<string, Array<{ id: string; name: string; childCount: number }>>();
  walk(file.document, {
    enter(node) {
      if (node.type !== 'COMPONENT') return;
      if (!node.children || node.children.length === 0) return;
      const print = fingerprint(node, depth);
      const list = componentPrints.get(print) ?? [];
      list.push({ id: node.id, name: node.name, childCount: node.children.length });
      componentPrints.set(print, list);
      return 'skip';
    },
  });

  const insideComponentOrInstance = (nodeId: string): boolean => {
    let parent = index.parentOf(nodeId);
    while (parent) {
      if (parent.type === 'COMPONENT' || parent.type === 'COMPONENT_SET' || parent.type === 'INSTANCE') return true;
      parent = index.parentOf(parent.id);
    }
    return false;
  };

  const matches: LookalikeMatch[] = [];
  walk(file.document, {
    enter(node) {
      if (node.type === 'COMPONENT' || node.type === 'COMPONENT_SET' || node.type === 'INSTANCE') return 'skip';
      if (node.type !== 'FRAME' && node.type !== 'GROUP') return;
      if (!node.children || node.children.length === 0) return;
      if (insideComponentOrInstance(node.id)) return;

      const candidates = componentPrints.get(fingerprint(node, depth));
      if (!candidates) return;
      const childCount = node.children.length;
      const component = candidates.find((c) => Math.abs(c.childCount - childCount) <= 1);
      if (!component) return;

      matches.push({
        candidateId: node.id,
        candidatePath: index.pathOf(node.id),
        componentId: component.id,
        componentName: component.name,
        driftedChannels: driftBetween(recordsById.get(node.id), recordsById.get(component.id)),
      });
    },
  });

  return matches;
}
