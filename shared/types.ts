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
}

export interface RepoSnapshot {
  metadata: RepoMetadata;
  tree: RepoTreeNode[];
  treeTruncated: boolean;
  keyFiles: RepoFile[];
  languages: Record<string, number>;
  fetchedAt: string;
}

export interface ArchitectureNode {
  id: string;
  name: string;
  layer: 'entry' | 'ui' | 'logic' | 'data' | 'infra';
  role: string;
  fileRef: string;
}

export interface CoreFlowStep {
  order: number;
  title: string;
  description: string;
  fileRef: string;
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
}

export interface SimulationResult {
  html: string;
  summary: string;
  interactiveHints: string[];
  generatedAt: string;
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
  research?: ResearchResult | null;
}

export interface BuildStreamEvent {
  type: 'status' | 'snapshot' | 'analysis' | 'progress' | 'simulation' | 'complete' | 'error';
  stage?: 'fetching' | 'analyzing' | 'generating';
  message?: string;
  charsGenerated?: number;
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
