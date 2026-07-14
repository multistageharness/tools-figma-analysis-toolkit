import type { NodeIndex } from '../../core/node-index.js';
import type { BindingChannel, PropertyRecord } from '../properties/types.js';

/** One styleable value in the file, classified bound (token/style) or raw. */
export interface ChannelValue {
  nodeId: string;
  nodePath: string;
  channel: BindingChannel;
  /** Hex string for colors, number for sizes/radii/spacing, summary string for effects. */
  value: string | number;
  bound: boolean;
  bindingRef?: string;
}

export interface ScanOptions {
  /** Include nodes whose ancestor chain contains an INSTANCE (default false). */
  includeInstances?: boolean;
}

function insideInstance(nodeId: string, index: NodeIndex): boolean {
  let parent = index.parentOf(nodeId);
  while (parent) {
    if (parent.type === 'INSTANCE') return true;
    parent = index.parentOf(parent.id);
  }
  return false;
}

/**
 * Classifies every styleable value across the given PropertyRecords per
 * channel. Channels with no value present are skipped rather than counted
 * as raw.
 */
export function scanBindings(records: PropertyRecord[], index: NodeIndex, opts: ScanOptions = {}): ChannelValue[] {
  const includeInstances = opts.includeInstances ?? false;
  const values: ChannelValue[] = [];

  for (const record of records) {
    if (!includeInstances && insideInstance(record.nodeId, index)) continue;

    const boundChannels = new Map<BindingChannel, string>();
    for (const binding of record.bindings) {
      if (!boundChannels.has(binding.channel)) boundChannels.set(binding.channel, binding.ref);
    }

    const emit = (channel: BindingChannel, value: string | number): void => {
      const bindingRef = boundChannels.get(channel);
      values.push({
        nodeId: record.nodeId,
        nodePath: record.nodePath,
        channel,
        value,
        bound: bindingRef !== undefined,
        bindingRef,
      });
    };

    for (const paint of record.fills) {
      if (paint.kind === 'solid') emit('fill', paint.hex);
    }
    for (const paint of record.strokes) {
      if (paint.kind === 'solid') emit('stroke', paint.hex);
    }
    if (record.typography?.size !== undefined) emit('text', record.typography.size);
    if (record.effects.length > 0) {
      emit('effect', record.effects.map((e) => `${e.type}(${e.radius ?? 0})`).join('+'));
    }
    if (record.cornerRadius !== undefined) emit('radius', record.cornerRadius);
    if (record.layout.itemSpacing !== undefined) emit('spacing', record.layout.itemSpacing);
    if (record.layout.padding) {
      for (const side of [
        record.layout.padding.left,
        record.layout.padding.right,
        record.layout.padding.top,
        record.layout.padding.bottom,
      ]) {
        emit('spacing', side);
      }
    }
  }

  return values;
}
