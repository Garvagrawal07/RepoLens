export type SimulationMode = 'fast' | 'deep';
export type SourceOrigin = 'source' | 'invented';

export interface RepoMetadata {
  owner: string;
  name: string;
  fullName: string;
  description: string;
  stars: number;
  forks: number;
  openIssues: number;
  language: string;
  topics: string[];
  defaultBranch: string;
  license: string | null;
  htmlUrl: string;
  homepage: string | null;
  pushedAt: string;
  sizeKb: number;
}

export interface RepoRateLimitInfo {
  remaining: number | null;
  limit: number | null;
  resetAt: string | null;
}

export interface FileSelectionSummary {
  entryPoints: string[];
  followedImports: number;
  totalSelectedChars: number;
  totalRepoChars: number;
  filesSelected: number;
  filesExcerpted: number;
  strategy: 'import-graph' | 'heuristic';
}

export interface RepoTreeNode {
  path: string;
  type: 'blob' | 'tree';
  size?: number;
}

export interface RepoFile {
  path: string;
  content: string;
  size: number;
  truncated: boolean;
  excerpted?: boolean;
  fullLength?: number;
  distance?: number;
  priority?: number;
}

export interface RepoSnapshot {
  metadata: RepoMetadata;
  tree: RepoTreeNode[];
  treeTruncated: boolean;
  keyFiles: RepoFile[];
  languages: Record<string, number>;
  fetchedAt: string;
  commitSha?: string;
  rateLimit?: RepoRateLimitInfo;
  selectionSummary?: FileSelectionSummary;
  cacheHit?: boolean;
}

export interface ArchitectureNode {
  id: string;
  name: string;
  layer: 'entry' | 'ui' | 'logic' | 'data' | 'infra';
  role: string;
  fileRef: string;
  fileExists?: boolean;
}

export interface CoreFlowStep {
  order: number;
  title: string;
  description: string;
  fileRef: string;
  fileExists?: boolean;
}

export interface SpecScreen {
  name: string;
  purpose: string;
  fileRef: string;
  origin: SourceOrigin;
  fileExists?: boolean;
}

export interface SpecRoute {
  path: string;
  method?: string;
  purpose: string;
  fileRef: string;
  origin: SourceOrigin;
  fileExists?: boolean;
}

export interface SpecControl {
  label: string;
  kind: 'button' | 'input' | 'tab' | 'toggle' | 'select' | 'form' | 'canvas' | 'command';
  action: string;
  fileRef: string;
  origin: SourceOrigin;
  fileExists?: boolean;
}

export interface SpecState {
  name: string;
  description: string;
  fileRef: string;
  origin: SourceOrigin;
  fileExists?: boolean;
}

export interface SpecDataShape {
  name: string;
  fields: string[];
  fileRef: string;
  origin: SourceOrigin;
  fileExists?: boolean;
}

export interface RepoAnalysis {
  appName: string;
  tagline: string;
  summary: string;
  appType: 'web-app' | 'cli' | 'library' | 'api' | 'game' | 'desktop' | 'tool';
  techStack: string[];
  entryPoints: string[];
  architectureNodes: ArchitectureNode[];
  coreFlows: CoreFlowStep[];
  simulatedFeatures: string[];
  keyInsights: string[];
  refinementSuggestions: string[];
  screens: SpecScreen[];
  routes: SpecRoute[];
  controls: SpecControl[];
  states: SpecState[];
  dataShapes: SpecDataShape[];
  omittedCapabilities: string[];
  verifiedFileRefs?: number;
  totalFileRefs?: number;
  missingFileRefs?: string[];
}

export interface SimulationVerification {
  ok: boolean;
  issues: string[];
  matchedControls: number;
  totalControls: number;
  controlCoverage: number;
  syntaxErrors: string[];
  sandboxViolations: string[];
}

export interface SimulationResult {
  html: string;
  summary: string;
  interactiveHints: string[];
  generatedAt: string;
  mode?: SimulationMode;
  repaired?: boolean;
  patchApplied?: boolean;
  verification?: SimulationVerification;
}

export interface SimulationVersion {
  id: string;
  label: string;
  instruction?: string;
  html: string;
  summary: string;
  interactiveHints: string[];
  generatedAt: string;
  mode?: SimulationMode;
  repaired?: boolean;
  patchApplied?: boolean;
  verification?: SimulationVerification;
}

export interface ResearchSource {
  url: string;
  title: string;
}

export interface ResearchResult {
  query: string;
  report: string;
  sources: ResearchSource[];
  searchQueries: string[];
  generatedAt: string;
}

export interface AskCitation {
  filePath: string;
  lines?: string;
  note: string;
}

export interface AskMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: AskCitation[];
  createdAt: string;
}

export interface HistoryEntry {
  id: string;
  fullName: string;
  repoUrl: string;
  appName: string;
  tagline: string;
  language: string;
  stars: number;
  savedAt: string;
  snapshot: RepoSnapshot;
  analysis: RepoAnalysis;
  simulation: SimulationResult;
  versions?: SimulationVersion[];
  research?: ResearchResult | null;
  sessionId?: string | null;
  mode?: SimulationMode;
}

export interface BuildStreamEvent {
  type: 'status' | 'snapshot' | 'analysis' | 'progress' | 'simulation' | 'simulation_error' | 'complete' | 'error';
  stage?: 'fetching' | 'analyzing' | 'generating' | 'verifying' | 'repairing';
  message?: string;
  charsGenerated?: number;
  sessionId?: string;
  mode?: SimulationMode;
  snapshot?: RepoSnapshot;
  analysis?: RepoAnalysis;
  simulation?: SimulationResult;
  error?: string;
}

export interface ResearchStreamEvent {
  type: 'status' | 'result' | 'error';
  message?: string;
  research?: ResearchResult;
  error?: string;
}
