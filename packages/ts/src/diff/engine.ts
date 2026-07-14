import type { AnalyzerContext } from '../core/analyzer.js';
import { buildNodeIndex } from '../core/node-index.js';
import type { FigmaFile } from '../core/types.js';
import { buildComponentCatalog } from '../analyzers/components/catalog.js';
import { buildInstanceGraph } from '../analyzers/components/instance-graph.js';
import type { ComponentGraph } from '../analyzers/components/types.js';
import { extractProperties } from '../analyzers/properties/extract.js';
import type { PropertyRecord, ResolvedPaint } from '../analyzers/properties/types.js';

const POSITION_TOLERANCE = 0.5;
const ALPHA_EPSILON = 1e-3;

export interface NodeChange {
  nodeId: string;
  nodePath: string;
  name: string;
  type: string;
  changedChannels?: string[];
}

export type ComponentApiChangeKind =
  | 'prop-added'
  | 'prop-removed'
  | 'prop-renamed'
  | 'value-added'
  | 'value-removed';

export interface ComponentApiChange {
  setId: string;
  setName: string;
  kind: ComponentApiChangeKind;
  prop: string;
  /** For renames. */
  from?: string;
  to?: string;
  /** For value-set changes. */
  values?: string[];
}

export interface FileDiff {
  added: NodeChange[];
  removed: NodeChange[];
  modified: NodeChange[];
  componentApiChanges: ComponentApiChange[];
  /** Component graphs of both snapshots, for blast-radius reporting. */
  oldGraph: ComponentGraph;
  newGraph: ComponentGraph;
}

interface Snapshot {
  records: Map<string, PropertyRecord>;
  graph: ComponentGraph;
}

function snapshot(file: FigmaFile): Snapshot {
  const index = buildNodeIndex(file);
  const ctx: AnalyzerContext = { file, index, options: {}, priorResults: new Map() };
  const records = new Map(extractProperties(ctx).map((r) => [r.nodeId, r]));
  const catalog = buildComponentCatalog(file, index);
  return { records, graph: buildInstanceGraph(file, index, catalog) };
}

function paintsEqual(a: ResolvedPaint[], b: ResolvedPaint[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const pa = a[i];
    const pb = b[i];
    if (pa.kind !== pb.kind) return false;
    if (pa.kind === 'solid' && pb.kind === 'solid') {
      if (pa.hex !== pb.hex || Math.abs(pa.alpha - pb.alpha) > ALPHA_EPSILON) return false;
    } else if (pa.kind === 'image' && pb.kind === 'image') {
      if (pa.imageRef !== pb.imageRef) return false;
    } else if (pa.kind === 'gradient' && pb.kind === 'gradient') {
      if (pa.stops.length !== pb.stops.length) return false;
      for (let s = 0; s < pa.stops.length; s++) {
        if (
          pa.stops[s].hex !== pb.stops[s].hex ||
          Math.abs(pa.stops[s].alpha - pb.stops[s].alpha) > ALPHA_EPSILON ||
          Math.abs(pa.stops[s].position - pb.stops[s].position) > ALPHA_EPSILON
        ) {
          return false;
        }
      }
    }
  }
  return true;
}

function boundsEqual(a: PropertyRecord, b: PropertyRecord): boolean {
  const ba = a.layout.bounds;
  const bb = b.layout.bounds;
  if (!ba && !bb) return true;
  if (!ba || !bb) return false;
  return (
    Math.abs(ba.x - bb.x) <= POSITION_TOLERANCE &&
    Math.abs(ba.y - bb.y) <= POSITION_TOLERANCE &&
    Math.abs(ba.width - bb.width) <= POSITION_TOLERANCE &&
    Math.abs(ba.height - bb.height) <= POSITION_TOLERANCE
  );
}

/** Channels whose values differ between two records. */
export function changedChannels(oldRecord: PropertyRecord, newRecord: PropertyRecord): string[] {
  const channels: string[] = [];
  if (!paintsEqual(oldRecord.fills, newRecord.fills)) channels.push('fill');
  if (!paintsEqual(oldRecord.strokes, newRecord.strokes)) channels.push('stroke');
  if ((oldRecord.cornerRadius ?? null) !== (newRecord.cornerRadius ?? null)) channels.push('radius');
  if (!boundsEqual(oldRecord, newRecord)) channels.push('bounds');
  const layoutSig = (r: PropertyRecord): string =>
    JSON.stringify([r.layout.mode ?? null, r.layout.itemSpacing ?? null, r.layout.padding ?? null, r.layout.sizingH ?? null, r.layout.sizingV ?? null]);
  if (layoutSig(oldRecord) !== layoutSig(newRecord)) channels.push('layout');
  if (JSON.stringify(oldRecord.typography ?? null) !== JSON.stringify(newRecord.typography ?? null)) channels.push('text');
  if (JSON.stringify(oldRecord.effects) !== JSON.stringify(newRecord.effects)) channels.push('effect');
  return channels;
}

interface VariantAxes {
  /** prop name → value set. */
  props: Map<string, Set<string>>;
  order: string[];
}

function variantAxesOf(graph: ComponentGraph, setId: string): VariantAxes {
  const props = new Map<string, Set<string>>();
  const order: string[] = [];
  for (const component of graph.components) {
    if (component.setId !== setId || !component.variantProps) continue;
    for (const [prop, value] of Object.entries(component.variantProps)) {
      if (!props.has(prop)) {
        props.set(prop, new Set());
        order.push(prop);
      }
      props.get(prop)!.add(value);
    }
  }
  return { props, order };
}

function diffComponentApis(oldGraph: ComponentGraph, newGraph: ComponentGraph): ComponentApiChange[] {
  const changes: ComponentApiChange[] = [];
  const oldSets = new Map(oldGraph.sets.map((s) => [s.id, s]));
  for (const newSet of newGraph.sets) {
    const oldSet = oldSets.get(newSet.id);
    if (!oldSet) continue;
    const oldAxes = variantAxesOf(oldGraph, newSet.id);
    const newAxes = variantAxesOf(newGraph, newSet.id);

    const removedProps = oldAxes.order.filter((p) => !newAxes.props.has(p));
    const addedProps = newAxes.order.filter((p) => !oldAxes.props.has(p));

    // A single remove+add pair at the same axis position reads as a rename.
    if (
      removedProps.length === 1 &&
      addedProps.length === 1 &&
      oldAxes.order.indexOf(removedProps[0]) === newAxes.order.indexOf(addedProps[0])
    ) {
      changes.push({
        setId: newSet.id,
        setName: newSet.name,
        kind: 'prop-renamed',
        prop: addedProps[0],
        from: removedProps[0],
        to: addedProps[0],
      });
    } else {
      for (const prop of removedProps) {
        changes.push({ setId: newSet.id, setName: newSet.name, kind: 'prop-removed', prop });
      }
      for (const prop of addedProps) {
        changes.push({ setId: newSet.id, setName: newSet.name, kind: 'prop-added', prop });
      }
    }

    for (const [prop, oldValues] of oldAxes.props) {
      const newValues = newAxes.props.get(prop);
      if (!newValues) continue;
      const removed = [...oldValues].filter((v) => !newValues.has(v));
      const added = [...newValues].filter((v) => !oldValues.has(v));
      if (removed.length > 0) {
        changes.push({ setId: newSet.id, setName: newSet.name, kind: 'value-removed', prop, values: removed });
      }
      if (added.length > 0) {
        changes.push({ setId: newSet.id, setName: newSet.name, kind: 'value-added', prop, values: added });
      }
    }
  }
  return changes;
}

/** Id-keyed comparison of two loaded snapshots at PropertyRecord granularity. */
export function diffFiles(oldFile: FigmaFile, newFile: FigmaFile): FileDiff {
  const oldSnapshot = snapshot(oldFile);
  const newSnapshot = snapshot(newFile);

  const added: NodeChange[] = [];
  const removed: NodeChange[] = [];
  const modified: NodeChange[] = [];

  for (const [id, newRecord] of newSnapshot.records) {
    const oldRecord = oldSnapshot.records.get(id);
    if (!oldRecord) {
      added.push({ nodeId: id, nodePath: newRecord.nodePath, name: pathLeaf(newRecord.nodePath), type: newRecord.type });
      continue;
    }
    const channels = changedChannels(oldRecord, newRecord);
    if (channels.length > 0) {
      modified.push({
        nodeId: id,
        nodePath: newRecord.nodePath,
        name: pathLeaf(newRecord.nodePath),
        type: newRecord.type,
        changedChannels: channels,
      });
    }
  }
  for (const [id, oldRecord] of oldSnapshot.records) {
    if (!newSnapshot.records.has(id)) {
      removed.push({ nodeId: id, nodePath: oldRecord.nodePath, name: pathLeaf(oldRecord.nodePath), type: oldRecord.type });
    }
  }

  return {
    added,
    removed,
    modified,
    componentApiChanges: diffComponentApis(oldSnapshot.graph, newSnapshot.graph),
    oldGraph: oldSnapshot.graph,
    newGraph: newSnapshot.graph,
  };
}

function pathLeaf(path: string): string {
  const parts = path.split(' > ');
  return parts[parts.length - 1] ?? path;
}
