import { readFileSync } from 'node:fs';
import {
  type ComponentMeta,
  type ComponentSetMeta,
  type DocumentNode,
  type FigmaFile,
  type FigmaNode,
  LoadError,
  type StyleMeta,
} from './types.js';

const KNOWN_TYPES = new Set([
  'DOCUMENT',
  'CANVAS',
  'FRAME',
  'GROUP',
  'TEXT',
  'COMPONENT',
  'COMPONENT_SET',
  'INSTANCE',
  'VECTOR',
  'RECTANGLE',
  'ELLIPSE',
  'LINE',
  'BOOLEAN_OPERATION',
  'SECTION',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function mapNode(raw: unknown, filePath: string, treePath: string): FigmaNode {
  if (!isRecord(raw)) {
    throw new LoadError(filePath, `node at ${treePath} is not an object`);
  }
  if (typeof raw.id !== 'string' || raw.id.length === 0) {
    throw new LoadError(filePath, `node at ${treePath} is missing a string 'id'`);
  }
  if (typeof raw.type !== 'string' || raw.type.length === 0) {
    throw new LoadError(filePath, `node ${raw.id} at ${treePath} is missing a string 'type'`);
  }

  const rawType = raw.type;
  const node: Record<string, unknown> = { ...raw };
  node.name = typeof raw.name === 'string' ? raw.name : '';

  if (KNOWN_TYPES.has(rawType)) {
    node.type = rawType;
    if (rawType === 'TEXT' && typeof raw.characters !== 'string') {
      node.characters = '';
    }
    if (rawType === 'INSTANCE' && typeof raw.componentId !== 'string') {
      node.componentId = '';
    }
  } else {
    node.type = 'UNKNOWN';
    node.rawType = rawType;
  }

  if (raw.children !== undefined) {
    if (!Array.isArray(raw.children)) {
      throw new LoadError(filePath, `node ${raw.id}: 'children' is not an array`);
    }
    node.children = raw.children.map((child, i) =>
      mapNode(child, filePath, `${treePath}/${node.name || raw.id}[${i}]`),
    );
  }

  return node as unknown as FigmaNode;
}

function mapMetaRecord<T>(value: unknown): Record<string, T> {
  if (!isRecord(value)) return {};
  return value as Record<string, T>;
}

/**
 * Loads a Figma REST file JSON from disk into a typed {@link FigmaFile}.
 * Throws {@link LoadError} with a path-and-reason message on malformed input.
 */
export function loadFigmaFile(filePath: string): FigmaFile {
  let raw: string;
  try {
    raw = readFileSync(filePath, 'utf8');
  } catch (err) {
    throw new LoadError(filePath, `cannot read file: ${(err as Error).message}`);
  }

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    throw new LoadError(filePath, `invalid JSON: ${(err as Error).message}`);
  }

  if (!isRecord(data)) {
    throw new LoadError(filePath, 'root of the file is not a JSON object');
  }
  if (typeof data.name !== 'string') {
    throw new LoadError(filePath, "missing required string property 'name'");
  }
  if (!isRecord(data.document)) {
    throw new LoadError(filePath, "missing required object property 'document'");
  }

  const document = mapNode(data.document, filePath, '');
  if (document.type !== 'DOCUMENT') {
    throw new LoadError(filePath, `document root has type '${data.document.type}', expected 'DOCUMENT'`);
  }
  if (!Array.isArray(document.children)) {
    (document as { children: FigmaNode[] }).children = [];
  }

  return {
    name: data.name,
    lastModified: typeof data.lastModified === 'string' ? data.lastModified : undefined,
    version: typeof data.version === 'string' ? data.version : undefined,
    document: document as DocumentNode,
    components: mapMetaRecord<ComponentMeta>(data.components),
    componentSets: mapMetaRecord<ComponentSetMeta>(data.componentSets),
    styles: mapMetaRecord<StyleMeta>(data.styles),
  };
}
