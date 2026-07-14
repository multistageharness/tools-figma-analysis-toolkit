import type {
  ComponentNode,
  ComponentSetNode,
  FigmaNode,
  FrameNode,
  InstanceNode,
  TextNode,
  VectorNode,
  RectangleNode,
  GroupNode,
  CanvasNode,
} from './types.js';
import { walk, type WalkOptions } from './walk.js';

export type SelectOptions = WalkOptions;

/** Collects all nodes under `root` (inclusive) matching `predicate`, in DFS order. */
export function select(
  root: FigmaNode,
  predicate: (node: FigmaNode) => boolean,
  opts: SelectOptions = {},
): FigmaNode[] {
  const out: FigmaNode[] = [];
  walk(
    root,
    {
      enter(node) {
        if (predicate(node)) out.push(node);
      },
    },
    opts,
  );
  return out;
}

interface NodeTypeMap {
  CANVAS: CanvasNode;
  FRAME: FrameNode;
  GROUP: GroupNode;
  TEXT: TextNode;
  COMPONENT: ComponentNode;
  COMPONENT_SET: ComponentSetNode;
  INSTANCE: InstanceNode;
  VECTOR: VectorNode;
  RECTANGLE: RectangleNode;
}

export function selectByType(root: FigmaNode, type: 'TEXT', opts?: SelectOptions): TextNode[];
export function selectByType(root: FigmaNode, type: 'INSTANCE', opts?: SelectOptions): InstanceNode[];
export function selectByType(root: FigmaNode, type: 'FRAME', opts?: SelectOptions): FrameNode[];
export function selectByType(root: FigmaNode, type: 'COMPONENT', opts?: SelectOptions): ComponentNode[];
export function selectByType<K extends keyof NodeTypeMap>(
  root: FigmaNode,
  type: K,
  opts?: SelectOptions,
): Array<NodeTypeMap[K]>;
export function selectByType(root: FigmaNode, type: keyof NodeTypeMap, opts: SelectOptions = {}): FigmaNode[] {
  return select(root, (node) => node.type === type, opts);
}

/** All INSTANCE nodes under `root` whose `componentId` matches. */
export function instancesOf(root: FigmaNode, componentId: string, opts: SelectOptions = {}): InstanceNode[] {
  return select(root, (node) => node.type === 'INSTANCE' && node.componentId === componentId, opts) as InstanceNode[];
}
