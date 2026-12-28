import type { RepoAnalysis } from '../shared/types.ts';

export interface BenchmarkChecklist {
  repo: string;
  appType: RepoAnalysis['appType'];
  expectedScreens: string[];
  expectedControls: string[];
  expectedRoutesOrApis: string[];
}

// Written benchmark checklists for 6 representative public repositories
// covering web apps, libraries, APIs, and developer tools (Section 5).
export const REPO_BENCHMARKS: BenchmarkChecklist[] = [
  {
    repo: 'excalidraw/excalidraw',
    appType: 'web-app',
    expectedScreens: ['canvas', 'toolbar', 'properties'],
    expectedControls: ['rectangle', 'ellipse', 'text', 'draw', 'undo', 'export'],
    expectedRoutesOrApis: ['exportToSvg', 'exportToBlob'],
  },
  {
    repo: 'chalk/chalk',
    appType: 'library',
    expectedScreens: ['playground', 'output'],
    expectedControls: ['bold', 'italic', 'underline', 'color', 'reset'],
    expectedRoutesOrApis: ['chalk.red', 'chalk.bg'],
  },
  {
    repo: 'vercel/swr',
    appType: 'library',
    expectedScreens: ['demo', 'cache'],
    expectedControls: ['mutate', 'revalidate', 'error', 'loading'],
    expectedRoutesOrApis: ['useSWR', 'SWRConfig'],
  },
  {
    repo: 'pmndrs/zustand',
    appType: 'library',
    expectedScreens: ['store', 'actions'],
    expectedControls: ['increment', 'reset', 'subscribe'],
    expectedRoutesOrApis: ['create', 'setState', 'getState'],
  },
  {
    repo: 'expressjs/express',
    appType: 'api',
    expectedScreens: ['explorer', 'response'],
    expectedControls: ['send', 'method', 'headers', 'body'],
    expectedRoutesOrApis: ['GET', 'POST', 'status'],
  },
  {
    repo: 'vitejs/vite',
    appType: 'tool',
    expectedScreens: ['dev', 'build'],
    expectedControls: ['hmr', 'bundle', 'plugin', 'config'],
    expectedRoutesOrApis: ['defineConfig', 'createServer'],
  },
];

export interface BenchmarkScore {
  repo: string;
  itemsFound: number;
  itemsExpected: number;
  score: number;
  missing: string[];
}

// Scores a generated simulation HTML + analysis objectively:
// (expected items present) / (total expected items).
export function scoreSimulationAgainstBenchmark(
  html: string,
  analysis: Partial<RepoAnalysis>,
  checklist: BenchmarkChecklist
): BenchmarkScore {
  const haystack = [
    html.replace(/<style[\s\S]*?<\/style>/gi, ' '),
    analysis.summary ?? '',
    ...(analysis.screens ?? []).map((s) => `${s.name} ${s.purpose}`),
    ...(analysis.controls ?? []).map((c) => `${c.label} ${c.action}`),
    ...(analysis.routes ?? []).map((r) => `${r.method ?? ''} ${r.path} ${r.purpose}`),
  ]
    .join(' ')
    .toLowerCase();

  const expected = [
    ...checklist.expectedScreens,
    ...checklist.expectedControls,
    ...checklist.expectedRoutesOrApis,
  ];
  const missing: string[] = [];
  let found = 0;

  for (const item of expected) {
    if (haystack.includes(item.toLowerCase())) found += 1;
    else missing.push(item);
  }

  return {
    repo: checklist.repo,
    itemsFound: found,
    itemsExpected: expected.length,
    score: expected.length > 0 ? Math.round((found / expected.length) * 100) / 100 : 1,
    missing,
  };
}
