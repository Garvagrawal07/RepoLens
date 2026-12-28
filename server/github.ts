import type {
  RepoFile,
  RepoMetadata,
  RepoRateLimitInfo,
  RepoSnapshot,
  RepoTreeNode,
  SimulationMode,
} from '../shared/types.ts';
import { readTextCapped } from './readText.ts';
import { limitTree } from './tree.ts';
import {
  allocateBudget,
  computeFilePriority,
  discoverEntryPoints,
  extractImportSpecifiers,
  isImportantStructureFile,
  resolveImportPath,
  type CandidateFile,
} from './selectFiles.ts';

const GITHUB_API_BASE = 'https://api.github.com';
const GITHUB_RAW_BASE = 'https://raw.githubusercontent.com';
const SEGMENT_REGEX = /^[A-Za-z0-9_.-]+$/;

const IGNORED_DIRS = new Set([
  'node_modules', '.git', '.next', '.nuxt', '.svelte-kit', 'dist', 'build',
  'out', 'coverage', '.cache', '__pycache__', '.venv', 'venv', 'target',
  'vendor', '.turbo', '.parcel-cache',
]);

const IGNORED_FILES = new Set([
  'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lockb', 'bun.lock',
  'Cargo.lock', 'Gemfile.lock', 'poetry.lock', 'composer.lock', '.DS_Store',
]);

const BINARY_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ico', '.bmp', '.avif',
  '.woff', '.woff2', '.ttf', '.eot', '.otf',
  '.mp4', '.webm', '.mov', '.mp3', '.wav', '.ogg', '.flac',
  '.zip', '.tar', '.gz', '.7z', '.rar', '.pdf', '.exe', '.dll', '.so', '.dylib',
  '.wasm', '.bin', '.pyc', '.class', '.jar', '.lock', '.map',
]);

export class GitHubError extends Error {
  override name = 'GitHubError';
  rateLimit?: RepoRateLimitInfo;

  constructor(message: string, rateLimit?: RepoRateLimitInfo) {
    super(message);
    this.rateLimit = rateLimit;
  }
}

export interface ParsedGitHubRepo {
  owner: string;
  repo: string;
  branch?: string;
}

// In-memory LRU snapshot cache keyed by owner/repo@commitSha+mode (max 20 entries)
const snapshotCache = new Map<string, { snapshot: RepoSnapshot; rawFiles: Map<string, string> }>();
const MAX_CACHE_ENTRIES = 20;

export interface FetchRepoResult {
  snapshot: RepoSnapshot;
  rawFiles: Map<string, string>;
}

function parseRateLimit(headers: Headers): RepoRateLimitInfo {
  const remRaw = headers.get('x-ratelimit-remaining');
  const limRaw = headers.get('x-ratelimit-limit');
  const resetRaw = headers.get('x-ratelimit-reset');
  const remaining = remRaw !== null && /^\d+$/.test(remRaw) ? Number(remRaw) : null;
  const limit = limRaw !== null && /^\d+$/.test(limRaw) ? Number(limRaw) : null;
  const resetAt =
    resetRaw !== null && /^\d+$/.test(resetRaw)
      ? new Date(Number(resetRaw) * 1000).toISOString()
      : null;
  return { remaining, limit, resetAt };
}

function formatResetHint(rateLimit?: RepoRateLimitInfo): string {
  if (!rateLimit?.resetAt) return '';
  const ms = new Date(rateLimit.resetAt).getTime() - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const mins = Math.ceil(ms / 60_000);
  const timeStr = new Date(rateLimit.resetAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return ` Resets in ~${mins} min (at ${timeStr}).`;
}

export function parseGitHubUrl(rawInput: string): ParsedGitHubRepo {
  const input = (rawInput || '').trim();
  if (!input) {
    throw new GitHubError('Please enter a public GitHub repository URL (for example, https://github.com/vercel/swr).');
  }

  let candidate = input;
  if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(candidate)) {
    candidate = `https://github.com/${candidate}`;
  } else if (/^github\.com\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new GitHubError('Invalid URL format. Paste a GitHub URL like https://github.com/owner/repo.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new GitHubError('Only http and https GitHub URLs are supported.');
  }

  const host = parsed.hostname.toLowerCase();
  if (host !== 'github.com' && host !== 'www.github.com') {
    throw new GitHubError('Only public github.com repositories are supported.');
  }

  const parts = parsed.pathname.split('/').filter(Boolean);
  if (parts.length < 2) {
    throw new GitHubError('Include both owner and repository name (for example, https://github.com/owner/repo).');
  }

  const owner = parts[0];
  const repo = parts[1].replace(/\.git$/i, '');

  if (
    !owner || !repo ||
    owner === '.' || owner === '..' ||
    repo === '.' || repo === '..' ||
    !SEGMENT_REGEX.test(owner) || !SEGMENT_REGEX.test(repo)
  ) {
    throw new GitHubError('Repository owner or name contains unsupported characters.');
  }

  let branch: string | undefined;
  if (parts[2] === 'tree' && parts[3]) {
    const rawBranch = decodeURIComponent(parts.slice(3).join('/'));
    if (rawBranch && !rawBranch.includes('..') && !rawBranch.startsWith('/')) {
      branch = rawBranch;
    }
  }

  return { owner, repo, branch };
}

function getGitHubHeaders(includeAuth = true, accept = 'application/vnd.github+json'): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: accept,
    'User-Agent': 'RepoLens-App/1.0',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const token = process.env.GITHUB_TOKEN?.trim();
  const isPlaceholder = !token || /^my[_-]/i.test(token) || /^your[_-]/i.test(token);
  if (includeAuth && token && !isPlaceholder) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function githubApiFetch(url: string, timeoutMs = 12_000): Promise<Response> {
  const headersWithAuth = getGitHubHeaders(true);
  const res = await fetch(url, {
    headers: headersWithAuth,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.status === 401 && headersWithAuth.Authorization) {
    return fetch(url, {
      headers: getGitHubHeaders(false),
      signal: AbortSignal.timeout(timeoutMs),
    });
  }
  return res;
}

function getExtension(filePath: string): string {
  const base = filePath.split('/').pop() || '';
  const idx = base.lastIndexOf('.');
  return idx >= 0 ? base.slice(idx).toLowerCase() : '';
}

function shouldSkipPath(filePath: string): boolean {
  const segments = filePath.split('/');
  for (let i = 0; i < segments.length - 1; i++) {
    if (IGNORED_DIRS.has(segments[i])) return true;
  }
  const fileName = segments[segments.length - 1];
  if (IGNORED_FILES.has(fileName)) return true;
  if (fileName.endsWith('.min.js') || fileName.endsWith('.min.css')) return true;
  const ext = getExtension(fileName);
  if (ext && BINARY_EXTS.has(ext)) return true;
  return false;
}

function sanitizeRelativeFilePath(filePath: string): string {
  const cleaned = (filePath || '').trim().replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('..') || cleaned.includes('\\') || cleaned.includes('\0')) {
    throw new GitHubError('Invalid repository file path.');
  }
  return cleaned;
}

export async function fetchRawRepoFile(
  owner: string,
  repo: string,
  branch: string,
  filePath: string,
  maxChars = 120_000
): Promise<RepoFile> {
  const isSegment = (s: string) => SEGMENT_REGEX.test(s) && s !== '.' && s !== '..';
  if (!isSegment(owner) || !isSegment(repo)) {
    throw new GitHubError('Invalid repository identifier.');
  }
  if (branch.split('/').some((part) => !part || part === '.' || part === '..')) {
    throw new GitHubError('Invalid branch name.');
  }
  const safePath = sanitizeRelativeFilePath(filePath);
  const encodedBranch = branch.split('/').map(encodeURIComponent).join('/');
  const encodedPath = safePath.split('/').map(encodeURIComponent).join('/');
  const url = `${GITHUB_RAW_BASE}/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodedBranch}/${encodedPath}`;

  const res = await fetch(url, {
    headers: { 'User-Agent': 'RepoLens-App/1.0' },
    signal: AbortSignal.timeout(10_000),
  });

  if (!res.ok) {
    throw new GitHubError(`Unable to fetch ${safePath} (HTTP ${res.status}).`);
  }

  const { text, truncated } = await readTextCapped(res, maxChars);
  return {
    path: safePath,
    content: truncated ? `${text}\n\n... [truncated]` : text,
    size: text.length,
    truncated,
    fullLength: text.length,
  };
}

function setCache(key: string, value: { snapshot: RepoSnapshot; rawFiles: Map<string, string> }): void {
  if (snapshotCache.has(key)) snapshotCache.delete(key);
  snapshotCache.set(key, value);
  while (snapshotCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = snapshotCache.keys().next().value;
    if (oldestKey) snapshotCache.delete(oldestKey);
    else break;
  }
}

export async function fetchGitHubRepositoryWithGraph(
  rawUrl: string,
  mode: SimulationMode = 'fast'
): Promise<FetchRepoResult> {
  const parsed = parseGitHubUrl(rawUrl);
  const repoEndpoint = `${GITHUB_API_BASE}/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}`;

  const metaRes = await githubApiFetch(repoEndpoint, 12_000);
  let rateLimit = parseRateLimit(metaRes.headers);

  if (metaRes.status === 404) {
    throw new GitHubError(`Repository "${parsed.owner}/${parsed.repo}" was not found or is private.`, rateLimit);
  }
  if (metaRes.status === 403) {
    if (rateLimit.remaining === 0) {
      throw new GitHubError(
        `GitHub API rate limit reached.${formatResetHint(rateLimit)} Set GITHUB_TOKEN on the server for higher limits.`,
        rateLimit
      );
    }
    throw new GitHubError(`Access denied while fetching "${parsed.owner}/${parsed.repo}" from GitHub.`, rateLimit);
  }
  if (!metaRes.ok) {
    throw new GitHubError(`GitHub returned HTTP ${metaRes.status} while loading repository metadata.`, rateLimit);
  }

  const repoJson = (await metaRes.json()) as {
    owner: { login: string };
    name: string;
    full_name: string;
    description: string | null;
    stargazers_count: number;
    forks_count: number;
    open_issues_count: number;
    language: string | null;
    topics?: string[];
    default_branch: string;
    license?: { spdx_id?: string; name?: string } | null;
    html_url: string;
    homepage?: string | null;
    pushed_at: string;
    size: number;
  };

  // A /tree/ URL may end in a folder path (tree/main/src), and branch names may
  // contain slashes, so try the longest candidate first and shorten on 404.
  const parts = (parsed.branch || repoJson.default_branch || 'main').split('/');
  let branch = '';
  let treeRes: globalThis.Response | null = null;
  for (let n = parts.length; n > 0 && n > parts.length - 5; n--) {
    branch = parts.slice(0, n).join('/');
    const encodedBranch = branch.split('/').map(encodeURIComponent).join('/');
    treeRes = await githubApiFetch(`${repoEndpoint}/git/trees/${encodedBranch}?recursive=1`, 14_000);
    rateLimit = parseRateLimit(treeRes.headers);
    if (treeRes.status !== 404) break;
  }

  if (!treeRes?.ok) {
    const resetSuffix = treeRes?.status === 403 && rateLimit.remaining === 0 ? formatResetHint(rateLimit) : '';
    throw new GitHubError(
      `Could not load the file tree for "${parsed.owner}/${parsed.repo}" (HTTP ${treeRes?.status}).${resetSuffix} Check the branch name or try again later.`,
      rateLimit
    );
  }

  const treeJson = (await treeRes.json()) as {
    sha?: string;
    tree?: Array<{ path: string; type: string; size?: number }>;
    truncated?: boolean;
  };

  const commitSha = typeof treeJson.sha === 'string' && treeJson.sha ? treeJson.sha : undefined;
  const cacheKey = commitSha ? `${repoJson.full_name.toLowerCase()}@${commitSha}:${mode}` : '';
  if (cacheKey && snapshotCache.has(cacheKey)) {
    const cached = snapshotCache.get(cacheKey)!;
    return {
      snapshot: { ...cached.snapshot, rateLimit, cacheHit: true },
      rawFiles: cached.rawFiles,
    };
  }

  const langRes = await githubApiFetch(`${repoEndpoint}/languages`, 10_000).catch(() => null);
  if (langRes?.headers) {
    const langRl = parseRateLimit(langRes.headers);
    if (langRl.remaining !== null) rateLimit = langRl;
  }

  const treeTruncated = Boolean(treeJson.truncated);
  const treeNodes: RepoTreeNode[] = (treeJson.tree ?? [])
    .filter((n) => (n.type === 'blob' || n.type === 'tree') && !shouldSkipPath(n.path))
    .map((n) => ({
      path: n.path,
      type: n.type === 'tree' ? 'tree' : 'blob',
      size: typeof n.size === 'number' ? n.size : undefined,
    }));

  const blobNodes = treeNodes.filter((n) => n.type === 'blob');
  const treeSet = new Set(blobNodes.map((n) => n.path));
  const totalRepoChars = blobNodes.reduce((sum, n) => sum + (n.size ?? 0), 0);

  const maxFilesToFetch = mode === 'deep' ? 38 : 22;
  const totalBudgetChars = mode === 'deep' ? 110_000 : 48_000;
  const perRawFetchCap = mode === 'deep' ? 60_000 : 42_000;

  // Step 1: Fetch package.json first if present to discover script entry points
  const rawFiles = new Map<string, string>();
  const fetchedSet = new Set<string>();
  const distanceMap = new Map<string, number>();

  let pkgText: string | undefined;
  const pkgNode = blobNodes.find((n) => n.path === 'package.json');
  if (pkgNode) {
    try {
      const f = await fetchRawRepoFile(repoJson.owner.login, repoJson.name, branch, 'package.json', 24_000);
      pkgText = f.content;
      rawFiles.set('package.json', f.content);
      fetchedSet.add('package.json');
      distanceMap.set('package.json', 0);
    } catch {
      // Optional
    }
  }

  const entryPoints = discoverEntryPoints(treeNodes, pkgText);
  const queue: Array<{ path: string; distance: number }> = [];
  for (const ep of entryPoints) {
    if (!fetchedSet.has(ep)) {
      queue.push({ path: ep, distance: 0 });
      distanceMap.set(ep, 0);
    }
  }

  let followedImports = 0;

  // Step 2: BFS import-graph walk across local source files (up to depth 3)
  let round = 0;
  while (queue.length > 0 && fetchedSet.size < maxFilesToFetch && round < 4) {
    const batch = queue
      .splice(0, Math.min(12, maxFilesToFetch - fetchedSet.size))
      .filter((item) => !fetchedSet.has(item.path) && treeSet.has(item.path));

    if (batch.length === 0) break;
    round += 1;

    const results = await Promise.allSettled(
      batch.map(async (item) => {
        const f = await fetchRawRepoFile(repoJson.owner.login, repoJson.name, branch, item.path, perRawFetchCap);
        return { path: item.path, content: f.content, distance: item.distance };
      })
    );

    const nextWave: Array<{ path: string; distance: number; priority: number }> = [];
    for (const r of results) {
      if (r.status !== 'fulfilled') continue;
      const { path, content, distance } = r.value;
      rawFiles.set(path, content);
      fetchedSet.add(path);
      distanceMap.set(path, Math.min(distanceMap.get(path) ?? distance, distance));

      if (distance < 3) {
        const specs = extractImportSpecifiers(content, path);
        for (const spec of specs) {
          const resolved = resolveImportPath(spec, path, treeSet);
          if (resolved && !fetchedSet.has(resolved) && !distanceMap.has(resolved)) {
            distanceMap.set(resolved, distance + 1);
            followedImports += 1;
            nextWave.push({
              path: resolved,
              distance: distance + 1,
              priority: computeFilePriority(resolved, distance + 1),
            });
          }
        }
      }
    }

    nextWave.sort((a, b) => b.priority - a.priority);
    for (const item of nextWave) {
      if (!fetchedSet.has(item.path)) {
        queue.push({ path: item.path, distance: item.distance });
      }
    }
  }

  // Step 3: Fill remaining slots with high-value components, routes, pages, shared types, styles
  if (fetchedSet.size < maxFilesToFetch) {
    const remainingSlots = maxFilesToFetch - fetchedSet.size;
    const extras = blobNodes
      .filter((n) => !fetchedSet.has(n.path) && (n.size ?? 0) <= 140_000 && isImportantStructureFile(n.path))
      .map((n) => ({ path: n.path, priority: computeFilePriority(n.path, 2) }))
      .sort((a, b) => b.priority - a.priority)
      .slice(0, remainingSlots);

    if (extras.length > 0) {
      const extraResults = await Promise.allSettled(
        extras.map(async (item) => {
          const f = await fetchRawRepoFile(repoJson.owner.login, repoJson.name, branch, item.path, perRawFetchCap);
          return { path: item.path, content: f.content };
        })
      );
      for (const r of extraResults) {
        if (r.status === 'fulfilled') {
          rawFiles.set(r.value.path, r.value.content);
          fetchedSet.add(r.value.path);
          distanceMap.set(r.value.path, 2);
        }
      }
    }
  }

  // Step 4: Share one unified total character budget across all fetched files
  const candidates: CandidateFile[] = [];
  for (const [path, content] of rawFiles.entries()) {
    const dist = distanceMap.get(path) ?? 2;
    candidates.push({
      path,
      content,
      fullLength: content.length,
      distance: dist,
      priority: computeFilePriority(path, dist),
    });
  }

  const keyFiles: RepoFile[] = allocateBudget(candidates, totalBudgetChars);
  const totalSelectedChars = keyFiles.reduce((sum, f) => sum + f.content.length, 0);
  const filesExcerpted = keyFiles.filter((f) => f.excerpted).length;

  let languages: Record<string, number> = {};
  if (langRes && langRes.ok) {
    try {
      languages = (await langRes.json()) as Record<string, number>;
    } catch {
      languages = {};
    }
  }

  const metadata: RepoMetadata = {
    owner: repoJson.owner.login,
    name: repoJson.name,
    fullName: repoJson.full_name,
    description: repoJson.description || 'Public GitHub repository',
    stars: repoJson.stargazers_count ?? 0,
    forks: repoJson.forks_count ?? 0,
    openIssues: repoJson.open_issues_count ?? 0,
    language: repoJson.language || Object.keys(languages)[0] || 'Code',
    topics: Array.isArray(repoJson.topics) ? repoJson.topics.slice(0, 10) : [],
    defaultBranch: branch,
    license:
      repoJson.license?.spdx_id && repoJson.license.spdx_id !== 'NOASSERTION'
        ? repoJson.license.spdx_id
        : repoJson.license?.name || null,
    htmlUrl: repoJson.html_url,
    homepage: repoJson.homepage?.trim() || null,
    pushedAt: repoJson.pushed_at,
    sizeKb: repoJson.size ?? 0,
  };

  const snapshot: RepoSnapshot = {
    metadata,
    tree: limitTree(treeNodes, 350),
    treeTruncated: treeTruncated || treeNodes.length > 350,
    keyFiles,
    languages,
    fetchedAt: new Date().toISOString(),
    commitSha,
    rateLimit,
    cacheHit: false,
    selectionSummary: {
      entryPoints: entryPoints.slice(0, 10),
      followedImports,
      totalSelectedChars,
      totalRepoChars,
      filesSelected: keyFiles.length,
      filesExcerpted,
      strategy: followedImports > 0 ? 'import-graph' : 'heuristic',
    },
  };

  if (cacheKey) {
    setCache(cacheKey, { snapshot, rawFiles });
  }

  return { snapshot, rawFiles };
}

// Backwards-compatible wrapper used by tests and callers expecting RepoSnapshot directly.
export async function fetchGitHubRepository(rawUrl: string): Promise<RepoSnapshot> {
  const { snapshot } = await fetchGitHubRepositoryWithGraph(rawUrl, 'fast');
  return snapshot;
}
