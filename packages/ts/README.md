# figma-insight

TypeScript/Node CLI + library that ingests a Figma file JSON (REST API `GET /v1/files/:key`
shape) and runs a suite of analyzers producing actionable pre-development insight.

Offline only: no Figma API access, no auth — you feed it an already-exported file JSON.
Variables/token definitions may arrive as a sidecar JSON via `--variables` (the REST file
payload does not embed full variable definitions).

## Install & build

```bash
npm install
npm run build
npm test
```

## Usage

```bash
figma-insight analyze <file.json> [options]   # full analyzer report
figma-insight score <file.json> [options]     # composite dev-readiness scorecard
figma-insight diff <old.json> <new.json>      # snapshot diff with breaking-change severity
```

| Option | Default | Meaning |
| --- | --- | --- |
| `--analyzers <ids>` | all | Comma-separated analyzer ids to run |
| `--format <md\|json\|both>` | `both` | Which report(s) to write |
| `--out <dir>` | `./figma-insight-report` | Output directory |
| `--variables <file>` | — | Variables sidecar JSON |
| `--no-fail-exit` | — | Always exit 0 even with `fail` findings |

Try it on the bundled fixture:

```bash
npm run demo
```

Exit codes: `0` clean, `1` fail-severity findings (unless `--no-fail-exit`) or load error,
`2` invalid arguments (e.g. unknown analyzer id).

`score` extras: `--weights <file>` overrides the category weight table (JSON, keys from the
table below, must sum to 1.0 — invalid files exit 2).
`diff` writes `diff.json`/`diff.md` and exits 1 on breaking component API changes
(variant property renames/removals, value removals).

## Analyzers

| Id | Category | What it does |
| --- | --- | --- |
| `node-census` | inventory | Counts nodes per type |
| `properties` | inventory | Normalized per-node paints, geometry, layout, typography, effects, bindings |
| `text-content` | inventory | Every piece of copy with screen attribution |
| `assets` | inventory | Image/vector catalog, duplicate embeds, missing export configs |
| `components` | inventory | Component & variant catalog + instance usage graph |
| `pages` | inventory | Page/screen map with device classes and cruft signals |
| `flows` | inventory | Prototype navigation graph, unreachable screens, dead ends |
| `token-adoption` | system-health | Bound vs raw styleable values, bind-to-variable suggestions |
| `style-drift` | system-health | Near-duplicate value clustering (OKLCH), consolidation suggestions |
| `reuse` | system-health | Reuse ratios + hand-rebuilt component lookalike detection |
| `naming` | system-health | Default layer names + naming convention audit |
| `variants` | system-health | Variant API hygiene (case drift, incomplete matrix, missing states) |
| `autolayout` | layout | Auto-layout coverage, sizing classification, fragile mixes |
| `spacing` | layout | Spacing histogram + grid conformance |
| `overflow` | layout | Text truncation and child-overflow risk from geometry |
| `contrast` | a11y | WCAG 2.1 contrast with effective-background resolution |
| `touch-targets` | a11y | Minimum font size and tap-target audits |
| `color-only` | a11y | States signaled by color alone |
| `placeholders` | content | Placeholder/unfinished copy detection |
| `copy-consistency` | content | Terminology drift across short action labels |
| `dev-readiness` | composite | Weighted 0–100 scorecard over all of the above |

## Testing

`npm test` runs everything below **with no Figma token, no network, and no corpus on disk.** That is
a hard invariant, not a nicety: CI has none of the three.

The suite has three tiers.

| Tier | Runs on | Where | Needs a token? |
| --- | --- | --- | --- |
| **Unit** | Hand-built trees and the two synthetic fixtures | `src/**/*.test.ts` | no |
| **Fixture (real-shape)** | 10 committed, redacted fixtures distilled from real Figma files | `src/real/` | no |
| **Corpus** | The 10 real Figma files themselves | `src/corpus/` | **yes**, to fetch |

### The fixture tier — real shapes, always on

`fixtures/real/<key>.json` are **distilled** from real Figma files: real structure (node types,
nesting, auto-layout, paints, variant tables, prototype wiring) with the proprietary content
scrubbed. Design copy, layer names, image handles, annotation labels, and hyperlink URLs are replaced
with signal-preserving surrogates — see `src/testing/distill.ts` for what each redaction preserves
and why. `fixtures/real/manifest.json` records where each fixture came from and how much of the
source survived.

These are committed, so this tier is always on. It is what gives CI real-shape coverage for free.

### The corpus tier — the real files, opt-in

The real payloads are large and carry proprietary design content, so they are **gitignored** and
fetched on demand:

```bash
FIGMA_TOKEN=figd_xxx npm run corpus:fetch --workspace=packages/ts
```

The fetch drives the sibling `../tools-figma-downloader` (this package never talks to the Figma API
itself). Any of `FIGMA_TOKEN`, `FIGMA_API_TOKEN`, or `FIGMA_ACCESS_TOKEN` works; with none set the
script exits 2 and writes nothing. Set `FIGMA_DOWNLOADER_BIN` if that sibling lives elsewhere.

With a corpus on disk, `src/corpus/` wakes up and adds: loader/traversal invariants over real trees,
a 21-analyzer × 10-file no-crash and determinism matrix, a real node-type census, a leak test proving
the committed fixtures carry nothing from the source, and a full-registry performance budget. With no
corpus, every one of those suites reports as skipped.

### Regenerating

```bash
npm run corpus:fetch    --workspace=packages/ts   # needs FIGMA_TOKEN; writes gitignored corpus/
npm run corpus:distill  --workspace=packages/ts   # corpus/  → fixtures/real/*.json + manifest.json
npm run corpus:goldens  --workspace=packages/ts   # fixtures → fixtures/real/goldens/*.json
```

`corpus:distill` needs a corpus; `corpus:goldens` does not (it reads the committed fixtures).

**The goldens** in `fixtures/real/goldens/` baseline every analyzer's metrics and finding counts per
fixture. `src/real/goldens.test.ts` compares each run against them — integer metrics exactly, floats
to 3dp. When it fails, **read the diff before regenerating**: a golden that moved because behavior
moved is a decision to make, not a file to overwrite.

## Library use

```ts
import { loadFigmaFile, buildNodeIndex, buildDefaultRegistry } from 'figma-insight';

const file = loadFigmaFile('my-file.json');
const index = buildNodeIndex(file);
const registry = buildDefaultRegistry();
const results = await registry.runAll({ file, index, options: {}, priorResults: new Map() });
```
