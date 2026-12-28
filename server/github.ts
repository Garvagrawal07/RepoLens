import type { RepoFile, RepoMetadata, RepoSnapshot, RepoTreeNode } from '../shared/types.ts';
import { readTextCapped } from './readText.ts';
import { limitTree } from './tree.ts';

const GITHUB_API_BASE = 'https://api.github.com';
const GITHUB_RAW_BASE = 'https://raw.githubusercontent.com';
const SEGMENT_REGEX = /^[A-Za-z0-9_.-]+$/;

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  '.next',
  '.nuxt',
  '.svelte-kit',
  'dist',
  'build',
  'out',
  'coverage',
  '.cache',
  '__pycache__',
  '.venv',
  'venv',
  'target',
  'vendor',
  '.turbo',
  '.parcel-cache',
]);

const IGNORED_FILES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lockb',
  'bun.lock',
  'Cargo.lock',
  'Gemfile.lock',
  'poetry.lock',
  'composer.lock',
  '.DS_Store',
]);

const BINARY_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ico', '.bmp', '.avif',
  '.woff', '.woff2', '.ttf', '.eot', '.otf',
  '.mp4', '.webm', '.mov', '.mp3', '.wav', '.ogg', '.flac',
  '.zip', '.tar', '.gz', '.7z', '.rar', '.pdf', '.exe', '.dll', '.so', '.dylib',
  '.wasm', '.bin', '.pyc', '.class', '.jar', '.lock', '.map',
]);

const TEXT_CODE_EXTS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.md', '.mdx',
  '.html', '.htm', '.css', '.scss', '.sass', '.less', '.vue', '.svelte',
  '.py', '.rs', '.go', '.java', '.kt', '.swift', '.rb', '.php', '.c', '.h',
  '.cpp', '.hpp', '.cs', '.dart', '.ex', '.exs', '.sh', '.bash', '.zsh',
  '.yml', '.yaml', '.toml', '.ini', '.env', '.sql', '.graphql', '.prisma',
]);

export class GitHubError extends Error {
  override name = 'GitHubError';
}

export interface ParsedGitHubRepo {
  owner: string;
  repo: string;
  branch?: string;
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
    !owner ||
    !repo ||
    owner === '.' ||
    owner === '..' ||
    repo === '.' ||
    repo === '..' ||
    !SEGMENT_REGEX.test(owner) ||
    !SEGMENT_REGEX.test(repo)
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

function scoreKeyFile(node: RepoTreeNode): number {
  if (node.type !== 'blob') return -1;
  const p = node.path;
  const lower = p.toLowerCase();
  const base = lower.split('/').pop() || '';
  const depth = p.split('/').length - 1;
  const ext = getExtension(base);

  if (node.size !== undefined && node.size > 160_000) return -1;

  let score = 0;

  // Documentation
  if (lower === 'readme.md' || lower === 'readme.mdx' || lower === 'readme') score += 120;
  else if (base === 'readme.md' && depth === 1) score += 45;

  // Manifests & configs
  const manifestScores: Record<string, number> = {
    'package.json': 115,
    'pyproject.toml': 110,
    'cargo.toml': 110,
    'go.mod': 110,
    'requirements.txt': 95,
    'pubspec.yaml': 100,
    'gemfile': 90,
    'composer.json': 95,
    'index.html': 95,
    'next.config.js': 55,
    'next.config.ts': 55,
    'next.config.mjs': 55,
    'vite.config.ts': 50,
    'vite.config.js': 50,
    'tailwind.config.ts': 40,
    'tailwind.config.js': 40,
    'tsconfig.json': 35,
  };
  if (depth === 0 && manifestScores[base]) score += manifestScores[base];
  else if (depth === 1 && manifestScores[base]) score += Math.round(manifestScores[base] * 0.5);

  // Entry points & core files
  const entryNames = new Set([
    'app.tsx', 'app.jsx', 'app.ts', 'app.js', 'app.vue', 'app.svelte',
    'page.tsx', 'page.jsx', 'layout.tsx', 'main.tsx', 'main.jsx',
    'main.ts', 'main.js', 'index.ts', 'index.js', 'index.tsx', 'index.jsx',
    'server.ts', 'server.js', 'main.py', 'app.py', 'cli.py', '__init__.py',
    'main.rs', 'lib.rs', 'main.go', 'cli.ts', 'cli.js', 'main.dart',
  ]);
  if (entryNames.has(base)) {
    score += depth <= 2 ? 90 - depth * 12 : 40;
  }

  // Reward core source directories
  if (/(^|\/)(src|app|lib|core|components|pages|routes|api|server|cmd|pkg|internal)\//.test(lower)) {
    score += 32;
  }

  // Penalize tests, docs noise, stories, fixtures, examples
  if (/(^|\/)(test|tests|__tests__|spec|e2e|fixtures|mocks|stories|storybook|\.github)\//.test(lower)) {
    score -= 45;
  }
  if (/\.(test|spec|stories)\./.test(base)) {
    score -= 45;
  }
  if (lower.endsWith('.d.ts')) score -= 35;

  // Prefer readable code/markup extensions
  if (TEXT_CODE_EXTS.has(ext)) score += 18;
  else if (ext) score -= 10;

  // Prefer concise, substantial files (300B - 24KB)
  const size = node.size ?? 2000;
  if (size >= 250 && size <= 24_000) score += 14;
  else if (size > 24_000 && size <= 60_000) score += 6;
  else if (size < 80) score -= 15;

  // Slight preference for shallower depth
  score -= depth * 5;

  return score;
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
  maxChars = 14_000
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
  };
}

export async function fetchGitHubRepository(rawUrl: string): Promise<RepoSnapshot> {
  const parsed = parseGitHubUrl(rawUrl);
  const repoEndpoint = `${GITHUB_API_BASE}/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}`;

  const metaRes = await githubApiFetch(repoEndpoint, 12_000);

  if (metaRes.status === 404) {
    throw new GitHubError(`Repository "${parsed.owner}/${parsed.repo}" was not found or is private.`);
  }
  if (metaRes.status === 403) {
    const remaining = metaRes.headers.get('x-ratelimit-remaining');
    if (remaining === '0') {
      throw new GitHubError('GitHub public API rate limit reached. Try again in a few minutes or configure GITHUB_TOKEN on the server.');
    }
    throw new GitHubError(`Access denied while fetching "${parsed.owner}/${parsed.repo}" from GitHub.`);
  }
  if (!metaRes.ok) {
    throw new GitHubError(`GitHub returned HTTP ${metaRes.status} while loading repository metadata.`);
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
    if (treeRes.status !== 404) break;
  }

  if (!treeRes?.ok) {
    throw new GitHubError(
      `Could not load the file tree for "${parsed.owner}/${parsed.repo}" (HTTP ${treeRes?.status}). Check the branch name or try again later.`
    );
  }

  const langRes = await githubApiFetch(`${repoEndpoint}/languages`, 10_000).catch(() => null);

  const treeJson = (await treeRes.json()) as {
    tree?: Array<{ path: string; type: string; size?: number }>;
    truncated?: boolean;
  };
  const treeTruncated = Boolean(treeJson.truncated);
  const treeNodes: RepoTreeNode[] = (treeJson.tree ?? [])
    .filter((n) => (n.type === 'blob' || n.type === 'tree') && !shouldSkipPath(n.path))
    .map((n) => ({
      path: n.path,
      type: n.type === 'tree' ? 'tree' : 'blob',
      size: typeof n.size === 'number' ? n.size : undefined,
    }));

  // Pick top key files to fetch contents for (compact high-signal set for fast analysis)
  const candidates = treeNodes
    .filter((n) => n.type === 'blob')
    .map((node) => ({ node, score: scoreKeyFile(node) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8);

  const fetchedFiles: RepoFile[] = [];
  let totalChars = 0;
  const maxTotalChars = 32_000;

  const fileResults = await Promise.allSettled(
    candidates.map(({ node }) =>
      fetchRawRepoFile(repoJson.owner.login, repoJson.name, branch, node.path, 5_500)
    )
  );

  for (const res of fileResults) {
    if (res.status === 'fulfilled') {
      if (totalChars + res.value.content.length <= maxTotalChars || fetchedFiles.length < 3) {
        fetchedFiles.push(res.value);
        totalChars += res.value.content.length;
      }
    }
  }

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
    license: repoJson.license?.spdx_id && repoJson.license.spdx_id !== 'NOASSERTION'
      ? repoJson.license.spdx_id
      : repoJson.license?.name || null,
    htmlUrl: repoJson.html_url,
    homepage: repoJson.homepage?.trim() || null,
    pushedAt: repoJson.pushed_at,
    sizeKb: repoJson.size ?? 0,
  };

  return {
    metadata,
    tree: limitTree(treeNodes, 350),
    treeTruncated: treeTruncated || treeNodes.length > 350,
    keyFiles: fetchedFiles,
    languages,
    fetchedAt: new Date().toISOString(),
  };
}
