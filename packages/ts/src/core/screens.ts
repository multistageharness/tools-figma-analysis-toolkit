import { nodeTypeOf, type FigmaNode } from './types.js';

/**
 * The single definition of "screen" — a top-level FRAME of a page.
 *
 * Figma lets designers wrap screens in SECTION containers, which pushes every
 * screen one level deeper without changing what it is. A SECTION is therefore
 * *transparent* for this purpose: it is descended through, never reported as a
 * screen itself.
 *
 * GROUP is deliberately NOT treated as transparent. It is a plausible candidate
 * — a group directly under a canvas wrapping frames would behave much like a
 * section — but no file in the corpus exercises that shape, so the arm would
 * ship untested. Add it here (and to `screensOf`'s recursion) once there is real
 * data to verify it against.
 *
 * `type` is never tested directly: SECTION only became a modelled type when it
 * was added to the loader's `KNOWN_TYPES`, and before that it loaded as
 * `{ type: 'UNKNOWN', rawType: 'SECTION' }`. `nodeTypeOf` returns the effective
 * type in both cases, so this stays correct either way.
 */
export function isTransparentContainer(node: FigmaNode): boolean {
  return nodeTypeOf(node) === 'SECTION';
}

/**
 * The screens of a container (normally a CANVAS): its FRAME children, descending
 * through any SECTION containers on the way down.
 */
export function screensOf(container: FigmaNode): FigmaNode[] {
  const screens: FigmaNode[] = [];
  for (const child of container.children ?? []) {
    if (child.type === 'FRAME') {
      screens.push(child);
    } else if (isTransparentContainer(child)) {
      screens.push(...screensOf(child));
    }
  }
  return screens;
}

/**
 * Given a node's ancestor chain from the page down to the node itself
 * (`chain[0]` is the direct child of the CANVAS), return the node's screen:
 * the first entry that is not a transparent container.
 *
 * Returns `undefined` when the chain is nothing but transparent containers —
 * i.e. for a SECTION itself, which is not a screen.
 */
export function screenFromChain(chain: FigmaNode[]): FigmaNode | undefined {
  for (const node of chain) {
    if (!isTransparentContainer(node)) return node;
  }
  return undefined;
}
