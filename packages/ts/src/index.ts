// Public library surface of figma-insight.
export * from './core/types.js';
export { loadFigmaFile } from './core/loader.js';
export { buildNodeIndex, type NodeIndex } from './core/node-index.js';
export { walk, type Visitor, type VisitResult, type WalkOptions } from './core/walk.js';
export { select, selectByType, instancesOf, type SelectOptions } from './core/select.js';
export * from './core/analyzer.js';
export { AnalyzerRegistry } from './core/registry.js';
export { nodeCensus } from './analyzers/node-census.js';
export * from './analyzers/properties/index.js';
export { textContentAnalyzer, type TextRecord } from './analyzers/text-content.js';
export { assetsAnalyzer, type ImageAssetRecord, type VectorAssetRecord } from './analyzers/assets.js';
export * from './analyzers/components/index.js';
export { pagesAnalyzer, deviceClassOf, type PageRecord, type ScreenRecord, type DeviceClass } from './analyzers/pages.js';
export { flowsAnalyzer, type FlowGraph, type FlowEdge, type FlowScreen } from './analyzers/flows.js';
export { tokenAdoptionAnalyzer, scanBindings, matchVariable, type ChannelValue, type ScanOptions } from './analyzers/token-adoption/index.js';
export * from './analyzers/style-drift/index.js';
export { reuseAnalyzer, fingerprint, findLookalikes, type LookalikeMatch } from './analyzers/reuse/index.js';
export { namingAnalyzer, isSlashPascal, DEFAULT_NAME_PATTERN, type NamingConfig } from './analyzers/naming.js';
export { variantsAnalyzer } from './analyzers/variants.js';
export * from './analyzers/layout/autolayout.js';
export { autolayoutAnalyzer } from './analyzers/layout/autolayout.js';
export { spacingAnalyzer } from './analyzers/layout/spacing.js';
export { overflowAnalyzer } from './analyzers/layout/overflow.js';
export { contrastAnalyzer, contrastRatio, relativeLuminance, compositeOver, isLargeText, resolveBackground, type BackgroundResolution } from './analyzers/a11y/contrast.js';
export { targetsAnalyzer, isInteractive, type InteractivityVerdict } from './analyzers/a11y/targets.js';
export { colorOnlyAnalyzer } from './analyzers/a11y/color-only.js';
export { placeholdersAnalyzer } from './analyzers/content/placeholders.js';
export { copyConsistencyAnalyzer, levenshtein } from './analyzers/content/copy-consistency.js';
export * from './analyzers/score/index.js';
export { scoreAnalyzer, validateWeights } from './analyzers/score/index.js';
export { diffFiles, changedChannels, type FileDiff, type NodeChange, type ComponentApiChange, type ComponentApiChangeKind } from './diff/engine.js';
export { buildDiffReport, blastRadius } from './diff/report.js';
export { buildReport, type Report, type ReportMeta } from './report/report.js';
export { renderJsonReport } from './report/json.js';
export { renderMarkdownReport, type MarkdownOptions } from './report/markdown.js';
export {
  buildDefaultRegistry,
  runAnalyze,
  runScore,
  loadVariablesSidecar,
  type AnalyzeOptions,
  type ReportFormat,
} from './cli/run-analyze.js';
