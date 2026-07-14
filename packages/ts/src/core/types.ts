/**
 * Typed model of a Figma REST API file (`GET /v1/files/:key` response shape).
 *
 * Known node types get their own interface in the `FigmaNode` union; anything
 * else is preserved as an `UnknownNode` with its original `rawType` and
 * children so traversal never loses subtrees.
 */

export interface Color {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Vector2 {
  x: number;
  y: number;
}

export interface VariableAlias {
  type: 'VARIABLE_ALIAS';
  id: string;
}

export type BoundVariables = Record<string, VariableAlias | VariableAlias[]>;

export interface ColorStop {
  position: number;
  color: Color;
}

export type PaintType =
  | 'SOLID'
  | 'GRADIENT_LINEAR'
  | 'GRADIENT_RADIAL'
  | 'GRADIENT_ANGULAR'
  | 'GRADIENT_DIAMOND'
  | 'IMAGE'
  | 'EMOJI'
  | 'VIDEO'
  | (string & {});

export interface Paint {
  type: PaintType;
  visible?: boolean;
  opacity?: number;
  /** SOLID paints */
  color?: Color;
  /** GRADIENT_* paints */
  gradientStops?: ColorStop[];
  gradientHandlePositions?: Vector2[];
  /** IMAGE paints */
  imageRef?: string;
  scaleMode?: string;
  blendMode?: string;
  boundVariables?: BoundVariables;
}

export interface Effect {
  type: 'INNER_SHADOW' | 'DROP_SHADOW' | 'LAYER_BLUR' | 'BACKGROUND_BLUR' | (string & {});
  visible?: boolean;
  radius?: number;
  color?: Color;
  offset?: Vector2;
  spread?: number;
  blendMode?: string;
  boundVariables?: BoundVariables;
}

export interface TypeStyle {
  fontFamily?: string;
  fontPostScriptName?: string | null;
  fontWeight?: number;
  fontSize?: number;
  italic?: boolean;
  lineHeightPx?: number;
  lineHeightPercent?: number;
  lineHeightPercentFontSize?: number;
  lineHeightUnit?: string;
  letterSpacing?: number;
  textCase?: string;
  textDecoration?: string;
  textAlignHorizontal?: 'LEFT' | 'RIGHT' | 'CENTER' | 'JUSTIFIED' | (string & {});
  textAlignVertical?: 'TOP' | 'CENTER' | 'BOTTOM' | (string & {});
  textAutoResize?: 'NONE' | 'WIDTH_AND_HEIGHT' | 'HEIGHT' | 'TRUNCATE' | (string & {});
  fills?: Paint[];
  boundVariables?: BoundVariables;
}

export interface LayoutConstraint {
  vertical: 'TOP' | 'BOTTOM' | 'CENTER' | 'TOP_BOTTOM' | 'SCALE' | (string & {});
  horizontal: 'LEFT' | 'RIGHT' | 'CENTER' | 'LEFT_RIGHT' | 'SCALE' | (string & {});
}

export interface ExportSetting {
  suffix?: string;
  format?: string;
  constraint?: { type?: string; value?: number };
}

export interface PrototypeAction {
  type?: string;
  destinationId?: string | null;
  navigation?: string;
  trigger?: { type?: string };
  [key: string]: unknown;
}

export interface Interaction {
  trigger?: { type?: string } | null;
  actions?: PrototypeAction[];
  [key: string]: unknown;
}

export interface FlowStartingPoint {
  nodeId: string;
  name?: string;
}

export interface ComponentPropertyDefinition {
  type: 'VARIANT' | 'BOOLEAN' | 'TEXT' | 'INSTANCE_SWAP' | (string & {});
  defaultValue?: unknown;
  variantOptions?: string[];
}

export interface ComponentPropertyValue {
  type?: string;
  value?: unknown;
}

/** Properties shared by (nearly) every node in the file tree. */
export interface BaseNodeProps {
  id: string;
  name: string;
  visible?: boolean;
  locked?: boolean;
  opacity?: number;
  blendMode?: string;

  fills?: Paint[];
  strokes?: Paint[];
  strokeWeight?: number;
  strokeAlign?: string;
  individualStrokeWeights?: { top: number; right: number; bottom: number; left: number };
  effects?: Effect[];

  absoluteBoundingBox?: Rect | null;
  absoluteRenderBounds?: Rect | null;
  constraints?: LayoutConstraint;
  clipsContent?: boolean;

  layoutMode?: 'NONE' | 'HORIZONTAL' | 'VERTICAL' | (string & {});
  layoutWrap?: 'NO_WRAP' | 'WRAP' | (string & {});
  itemSpacing?: number;
  counterAxisSpacing?: number;
  paddingLeft?: number;
  paddingRight?: number;
  paddingTop?: number;
  paddingBottom?: number;
  primaryAxisSizingMode?: 'FIXED' | 'AUTO' | (string & {});
  counterAxisSizingMode?: 'FIXED' | 'AUTO' | (string & {});
  primaryAxisAlignItems?: string;
  counterAxisAlignItems?: string;
  layoutSizingHorizontal?: 'FIXED' | 'HUG' | 'FILL' | (string & {});
  layoutSizingVertical?: 'FIXED' | 'HUG' | 'FILL' | (string & {});
  layoutGrow?: number;
  layoutAlign?: string;
  layoutPositioning?: 'AUTO' | 'ABSOLUTE' | (string & {});

  cornerRadius?: number;
  rectangleCornerRadii?: number[];

  /** styleType (fill/text/effect/stroke/grid) → style id, per the REST payload. */
  styles?: Record<string, string>;
  boundVariables?: BoundVariables;
  exportSettings?: ExportSetting[];

  transitionNodeID?: string | null;
  transitionDuration?: number;
  transitionEasing?: string;
  interactions?: Interaction[];

  children?: FigmaNode[];
}

export interface DocumentNode extends BaseNodeProps {
  type: 'DOCUMENT';
  children: FigmaNode[];
}

export interface CanvasNode extends BaseNodeProps {
  type: 'CANVAS';
  children: FigmaNode[];
  backgroundColor?: Color;
  flowStartingPoints?: FlowStartingPoint[];
  prototypeStartNodeID?: string | null;
}

export interface FrameNode extends BaseNodeProps {
  type: 'FRAME';
}

export interface GroupNode extends BaseNodeProps {
  type: 'GROUP';
}

export interface TextNode extends BaseNodeProps {
  type: 'TEXT';
  characters: string;
  style?: TypeStyle;
  characterStyleOverrides?: number[];
  styleOverrideTable?: Record<string, TypeStyle>;
}

export interface ComponentNode extends BaseNodeProps {
  type: 'COMPONENT';
  componentPropertyDefinitions?: Record<string, ComponentPropertyDefinition>;
}

export interface ComponentSetNode extends BaseNodeProps {
  type: 'COMPONENT_SET';
  componentPropertyDefinitions?: Record<string, ComponentPropertyDefinition>;
}

export interface InstanceNode extends BaseNodeProps {
  type: 'INSTANCE';
  componentId: string;
  componentProperties?: Record<string, ComponentPropertyValue>;
  overrides?: unknown[];
  isExposedInstance?: boolean;
}

export interface VectorNode extends BaseNodeProps {
  type: 'VECTOR';
}

export interface RectangleNode extends BaseNodeProps {
  type: 'RECTANGLE';
}

export interface EllipseNode extends BaseNodeProps {
  type: 'ELLIPSE';
}

export interface LineNode extends BaseNodeProps {
  type: 'LINE';
}

export interface BooleanOperationNode extends BaseNodeProps {
  type: 'BOOLEAN_OPERATION';
}

/** A canvas-level organizational container. Screens are commonly nested inside one. */
export interface SectionNode extends BaseNodeProps {
  type: 'SECTION';
}

/**
 * Any node type the loader does not model explicitly (STAR, POLYGON, SLICE,
 * …). The original type string is kept in `rawType`; base properties and
 * children are preserved.
 */
export interface UnknownNode extends BaseNodeProps {
  type: 'UNKNOWN';
  rawType: string;
}

export type FigmaNode =
  | DocumentNode
  | CanvasNode
  | FrameNode
  | GroupNode
  | TextNode
  | ComponentNode
  | ComponentSetNode
  | InstanceNode
  | VectorNode
  | RectangleNode
  | EllipseNode
  | LineNode
  | BooleanOperationNode
  | SectionNode
  | UnknownNode;

export type FigmaNodeType = FigmaNode['type'];

/** Returns the node's effective type: `rawType` for unknown nodes, `type` otherwise. */
export function nodeTypeOf(node: FigmaNode): string {
  return node.type === 'UNKNOWN' ? node.rawType : node.type;
}

export interface ComponentMeta {
  key?: string;
  name: string;
  description?: string;
  componentSetId?: string;
  remote?: boolean;
  documentationLinks?: unknown[];
}

export interface ComponentSetMeta {
  key?: string;
  name: string;
  description?: string;
  remote?: boolean;
}

export interface StyleMeta {
  key?: string;
  name: string;
  styleType: 'FILL' | 'TEXT' | 'EFFECT' | 'GRID' | (string & {});
  description?: string;
  remote?: boolean;
}

export interface FigmaFile {
  name: string;
  lastModified?: string;
  version?: string;
  document: DocumentNode;
  components: Record<string, ComponentMeta>;
  componentSets: Record<string, ComponentSetMeta>;
  styles: Record<string, StyleMeta>;
}

/** Thrown by the loader on unreadable, unparseable, or structurally invalid input. */
export class LoadError extends Error {
  readonly path: string;
  readonly reason: string;

  constructor(path: string, reason: string) {
    super(`${path}: ${reason}`);
    this.name = 'LoadError';
    this.path = path;
    this.reason = reason;
  }
}
