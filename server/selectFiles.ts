import type { RepoFile, RepoTreeNode } from '../shared/types.ts';

const RESOLVE_EXTS = [
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs',
  '.vue', '.svelte', '.css', '.scss', '.json',
];

const ENTRY_BASENAMES = new Set([
  'index.html', 'package.json', 'readme.md', 'readme.mdx', 'readme',
  'main.tsx', 'main.jsx', 'main.ts', 'main.js',
  'app.tsx', 'app.jsx', 'app.ts', 'app.js', 'app.vue', 'app.svelte',
  'page.tsx', 'page.jsx', 'layout.tsx', 'layout.jsx',
  'server.ts', 'server.js', 'server.mjs',
  'index.tsx', 'index.jsx', 'index.ts', 'index.js',
  'cli.ts', 'cli.js', 'main.py', 'app.py', 'cli.py', '__init__.py',
  'main.go', 'main.rs', 'lib.rs', 'main.dart',
  'pyproject.toml', 'cargo.toml', 'go.mod', 'pubspec.yaml',
]);

const UI_OR_ROUTE_DIR_RE = /(^|\/)(components|pages|routes|views|screens|hooks|store|stores|lib|utils|shared|types|api|server|core|cmd|pkg|internal|styles|theme)\//i;
const STYLE_OR_THEME_FILE_RE = /(^|\/)(index|globals?|app|main|styles?|theme)\.(css|scss|sass|less)$|tailwind\.config\.(ts|js|mjs|cjs)$/i;
const LOW_SIGNAL_CONFIG_RE = /(^|\/)(tsconfig.*\.json|vite\.config\..*|vitest\.config\..*|jest\.config\..*|eslint.*|prettier.*|\.eslintrc.*|postcss\.config\..*|babel\.config\..*)$/i;
const TEST_OR_FIXTURE_RE = /(^|\/)(test|tests|__tests__|spec|e2e|fixtures|mocks|stories|storybook|\.github)\/|\.(test|spec|stories)\./i;

export interface CandidateFile {
  path: string;
  content: string;
  priority: number;
  distance: number;
  fullLength: number;
}

export function extractImportSpecifiers(content: string, filePath: string): string[] {
  const specs = new Set<string>();
  const lower = filePath.toLowerCase();

  if (lower.endsWith('.html') || lower.endsWith('.htm')) {
    for (const m of content.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)) {
      specs.add(m[1]);
    }
    for (const m of content.matchAll(/<link[^>]+href=["']([^"']+)["']/gi)) {
      if (!/^https?:\/\//i.test(m[1]) && !m[1].startsWith('//')) specs.add(m[1]);
    }
    return Array.from(specs);
  }

  if (/\.(css|scss|sass|less)$/.test(lower)) {
    for (const m of content.matchAll(/@import\s+(?:url\()?["']([^"']+)["']\)?/gi)) {
      specs.add(m[1]);
    }
    return Array.from(specs);
  }

  const patterns = [
    /\bimport\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g,
    /\bexport\s+(?:type\s+)?(?:\*|\{[\s\S]*?\})\s+from\s+["']([^"']+)["']/g,
    /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const re of patterns) {
    for (const m of content.matchAll(re)) {
      const s = m[1].trim();
      if (s) specs.add(s);
    }
  }

  return Array.from(specs);
}

function dirname(filePath: string): string {
  const idx = filePath.lastIndexOf('/');
  return idx >= 0 ? filePath.slice(0, idx) : '';
}

function normalizeJoin(baseDir: string, relative: string): string {
  const raw = baseDir ? `${baseDir}/${relative}` : relative;
  const parts = raw.split('/');
  const out: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return out.join('/');
}

export function parsePackageJsonEntries(packageJsonText: string, treeSet: Set<string>): string[] {
  const entries: string[] = [];
  try {
    const pkg = JSON.parse(packageJsonText) as Record<string, unknown>;
    const pushIfExists = (candidate: unknown) => {
      if (typeof candidate !== 'string') return;
      const cleaned = candidate.trim().replace(/^\.\//, '').replace(/^\/+/, '');
      if (treeSet.has(cleaned)) entries.push(cleaned);
    };

    pushIfExists(pkg.main);
    pushIfExists(pkg.module);
    pushIfExists(pkg.types);

    if (typeof pkg.bin === 'string') {
      pushIfExists(pkg.bin);
    } else if (pkg.bin && typeof pkg.bin === 'object') {
      for (const v of Object.values(pkg.bin as Record<string, unknown>)) pushIfExists(v);
    }

    if (pkg.scripts && typeof pkg.scripts === 'object') {
      for (const cmd of Object.values(pkg.scripts as Record<string, unknown>)) {
        if (typeof cmd !== 'string') continue;
        for (const m of cmd.matchAll(/(?:^|\s)((?:\.\/)?[A-Za-z0-9_/-]+\.(?:ts|tsx|js|jsx|mjs|cjs))(?=\s|$)/g)) {
          pushIfExists(m[1]);
        }
      }
    }
  } catch {
    // Ignore malformed package.json
  }
  return Array.from(new Set(entries));
}

export function resolveImportPath(
  specifier: string,
  fromFile: string,
  treeSet: Set<string>
): string | null {
  if (!specifier || /^https?:\/\//i.test(specifier) || specifier.startsWith('data:')) {
    return null;
  }
  const cleanSpec = specifier.split('?')[0].split('#')[0];
  let baseCandidate: string | null = null;

  if (cleanSpec.startsWith('./') || cleanSpec.startsWith('../')) {
    baseCandidate = normalizeJoin(dirname(fromFile), cleanSpec);
  } else if (cleanSpec.startsWith('@/') || cleanSpec.startsWith('~/')) {
    const rest = cleanSpec.slice(2);
    const matchesSrc =
      treeSet.has(`src/${rest}`) ||
      RESOLVE_EXTS.some((e) => treeSet.has(`src/${rest}${e}`)) ||
      ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'].some((e) => treeSet.has(`src/${rest}/index${e}`));
    baseCandidate = matchesSrc ? `src/${rest}` : rest;
  } else if (cleanSpec.startsWith('/')) {
    baseCandidate = cleanSpec.replace(/^\/+/, '');
  } else {
    return null;
  }

  if (!baseCandidate) return null;
  if (treeSet.has(baseCandidate)) return baseCandidate;

  const stripped = baseCandidate.replace(/\.(js|jsx|mjs|cjs)$/, '');
  for (const ext of RESOLVE_EXTS) {
    if (treeSet.has(`${baseCandidate}${ext}`)) return `${baseCandidate}${ext}`;
    if (stripped !== baseCandidate && treeSet.has(`${stripped}${ext}`)) return `${stripped}${ext}`;
  }

  for (const ext of ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']) {
    const idx = `${baseCandidate}/index${ext}`;
    if (treeSet.has(idx)) return idx;
  }

  return null;
}

export function isImportantStructureFile(path: string): boolean {
  const lower = path.toLowerCase();
  if (TEST_OR_FIXTURE_RE.test(lower)) return false;
  if (lower.endsWith('.d.ts')) return false;
  if (STYLE_OR_THEME_FILE_RE.test(lower)) return true;
  if (UI_OR_ROUTE_DIR_RE.test(lower)) {
    return /\.(ts|tsx|js|jsx|mjs|vue|svelte|css|scss|py|go|rs|dart)$/i.test(lower);
  }
  return false;
}

export function computeFilePriority(path: string, distance: number): number {
  const lower = path.toLowerCase();
  const base = lower.split('/').pop() || '';
  const depth = path.split('/').length - 1;
  let score = 50;

  if (lower === 'readme.md' || lower === 'readme.mdx') score = 96;
  else if (lower === 'package.json') score = 92;
  else if (/^(app\.(tsx|jsx|ts|js|vue|svelte)|page\.(tsx|jsx)|layout\.(tsx|jsx))$/.test(base) && depth <= 2) score = 100;
  else if (/^(server\.(ts|js|mjs)|main\.(tsx|jsx|ts|js|py|go|rs|dart)|cli\.(ts|js|py))$/.test(base) && depth <= 2) score = 95;
  else if (lower === 'index.html') score = 78;
  else if (STYLE_OR_THEME_FILE_RE.test(lower)) score = 76;
  else if (/(^|\/)(components|pages|routes|views|screens)\//.test(lower)) score = 84;
  else if (/(^|\/)(shared|types|api|server|core|store|stores|hooks)\//.test(lower)) score = 82;
  else if (LOW_SIGNAL_CONFIG_RE.test(lower)) score = 22;
  else if (TEST_OR_FIXTURE_RE.test(lower)) score = 10;

  score += Math.max(0, 14 - distance * 4);
  score -= Math.min(depth * 2, 10);
  return score;
}

export function discoverEntryPoints(
  tree: RepoTreeNode[],
  packageJsonText?: string
): string[] {
  const blobPaths = tree.filter((n) => n.type === 'blob').map((n) => n.path);
  const treeSet = new Set(blobPaths);
  const found: string[] = [];

  if (packageJsonText) {
    found.push(...parsePackageJsonEntries(packageJsonText, treeSet));
  }

  for (const path of blobPaths) {
    const lower = path.toLowerCase();
    const base = lower.split('/').pop() || '';
    const depth = path.split('/').length - 1;
    if (TEST_OR_FIXTURE_RE.test(lower) || lower.endsWith('.d.ts')) continue;
    if (depth <= 2 && ENTRY_BASENAMES.has(base)) {
      found.push(path);
    }
  }

  for (const path of blobPaths) {
    const lower = path.toLowerCase();
    const depth = path.split('/').length - 1;
    if (TEST_OR_FIXTURE_RE.test(lower) || lower.endsWith('.d.ts')) continue;
    if (STYLE_OR_THEME_FILE_RE.test(lower)) {
      found.push(path);
    } else if (depth <= 3 && /(^|\/)(shared\/types|src\/types|types\/index|app\/page|app\/layout|src\/routes)\./i.test(lower)) {
      found.push(path);
    }
  }

  return Array.from(new Set(found)).slice(0, 16);
}

// For oversized source files, keep imports, exports, types, component signatures,
// route definitions, and JSX returns instead of naively slicing the first N chars.
export function extractSmartExcerpt(
  content: string,
  filePath: string,
  maxChars: number
): { text: string; excerpted: boolean } {
  if (content.length <= maxChars) {
    return { text: content, excerpted: false };
  }

  if (/\.(md|mdx|json|toml|yaml|yml)$/i.test(filePath)) {
    const headLen = Math.floor(maxChars * 0.72);
    const tailLen = Math.max(0, maxChars - headLen - 40);
    return {
      text: `${content.slice(0, headLen)}\n\n... [excerpted middle] ...\n\n${tailLen > 0 ? content.slice(-tailLen) : ''}`.trim(),
      excerpted: true,
    };
  }

  const lines = content.split('\n');
  const importantIndices = new Set<number>();

  // Always include top imports and structural lines (exports, types, routes, components, JSX controls)
  const structuralRe =
    /^\s*(?:export\b|import\b|type\s+\w+|interface\s+\w+|class\s+\w+|function\s+\w+|async\s+function\s+\w+|const\s+[A-Z]\w*\s*=|def\s+\w+|func\s+\w+|pub\s+(?:fn|struct|enum)|app\.(?:get|post|put|patch|delete|use)\(|router\.(?:get|post|put|patch|delete|use)\(|<Route\b|return\s*\(|<main\b|<header\b|<nav\b|<form\b|<button\b|<input\b|<table\b|<section\b|onClick=|onSubmit=|onChange=|aria-label=|placeholder=|data-testid=)/;

  const headCap = Math.min(12, Math.max(4, Math.floor(maxChars / 120)));
  for (let i = 0; i < Math.min(headCap, lines.length); i++) {
    if (structuralRe.test(lines[i]) || i < 4) importantIndices.add(i);
  }

  for (let i = 0; i < lines.length; i++) {
    if (structuralRe.test(lines[i])) {
      importantIndices.add(i);
      if (lines[i].includes('return (') && i + 1 < lines.length) importantIndices.add(i + 1);
    }
  }

  const tailCap = Math.min(10, Math.max(3, Math.floor(maxChars / 200)));
  for (let i = Math.max(0, lines.length - tailCap); i < lines.length; i++) importantIndices.add(i);

  const sorted = Array.from(importantIndices).sort((a, b) => a - b);
  const chunks: string[] = [];
  let length = 0;
  let prev = -2;

  for (const idx of sorted) {
    const line = lines[idx];
    const gap = idx > prev + 1 && prev >= 0;
    const prefix = gap ? '... [excerpted] ...\n' : '';
    const addition = `${prefix}${line}\n`;
    if (length + addition.length > maxChars) {
      if (length < maxChars * 0.85 && idx < lines.length - 1) {
        continue;
      }
      break;
    }
    chunks.push(addition);
    length += addition.length;
    prev = idx;
  }

  const combined = chunks.join('').trim();
  if (!combined || combined.length < Math.min(200, maxChars * 0.4)) {
    return {
      text: `${content.slice(0, Math.max(0, maxChars - 24))}\n... [truncated]`,
      excerpted: true,
    };
  }
  return { text: combined, excerpted: true };
}

export function allocateBudget(
  candidates: CandidateFile[],
  totalBudgetChars: number
): RepoFile[] {
  const sorted = [...candidates].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    return a.distance - b.distance;
  });

  const unique: CandidateFile[] = [];
  const seen = new Set<string>();
  for (const c of sorted) {
    if (!seen.has(c.path)) {
      seen.add(c.path);
      unique.push(c);
    }
  }

  const allocations = new Map<string, number>();
  let remaining = totalBudgetChars;

  // Pass 1: fair floor so every imported file reaches the model
  const perFileFloor = Math.min(1_800, Math.floor(totalBudgetChars / Math.max(unique.length, 1)));
  for (const c of unique) {
    if (remaining <= 0) break;
    const want = Math.min(c.content.length, perFileFloor);
    allocations.set(c.path, want);
    remaining -= want;
  }

  // Pass 2: priority share up to maxSingleFile
  const maxSingleFile = Math.max(6_500, Math.floor(totalBudgetChars * 0.28));
  for (const c of unique) {
    if (remaining <= 0) break;
    const current = allocations.get(c.path) ?? 0;
    const cap = Math.min(c.content.length, maxSingleFile);
    if (current < cap) {
      const extra = Math.min(cap - current, remaining);
      allocations.set(c.path, current + extra);
      remaining -= extra;
    }
  }

  // Pass 3: spend leftover budget on remaining file content
  if (remaining > 0) {
    for (const c of unique) {
      if (remaining <= 0) break;
      const current = allocations.get(c.path) ?? 0;
      if (current < c.content.length) {
        const extra = Math.min(c.content.length - current, remaining);
        allocations.set(c.path, current + extra);
        remaining -= extra;
      }
    }
  }

  const out: RepoFile[] = [];
  for (const c of unique) {
    const budget = allocations.get(c.path) ?? 0;
    if (budget <= 0) continue;
    const { text, excerpted } = extractSmartExcerpt(c.content, c.path, budget);
    out.push({
      path: c.path,
      content: text,
      size: text.length,
      truncated: excerpted || c.fullLength > c.content.length,
      excerpted,
      fullLength: c.fullLength,
      distance: c.distance,
      priority: c.priority,
    });
  }
  return out;
}
