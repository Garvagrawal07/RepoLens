import type {
  ArchitectureNode,
  CoreFlowStep,
  RepoAnalysis,
  RepoMetadata,
  RepoSnapshot,
  RepoTreeNode,
  SimulationMode,
  SourceOrigin,
  SpecControl,
  SpecDataShape,
  SpecRoute,
  SpecScreen,
  SpecState,
} from '../shared/types.ts';

const VALID_APP_TYPES = new Set<RepoAnalysis['appType']>([
  'web-app', 'cli', 'library', 'api', 'game', 'desktop', 'tool',
]);
const VALID_LAYERS = new Set<ArchitectureNode['layer']>([
  'entry', 'ui', 'logic', 'data', 'infra',
]);
const VALID_CONTROL_KINDS = new Set<SpecControl['kind']>([
  'button', 'input', 'tab', 'toggle', 'select', 'form', 'canvas', 'command',
]);

function asCleanString(v: unknown, maxLen = 400, fallback = ''): string {
  if (typeof v !== 'string') return fallback;
  return v.trim().slice(0, maxLen);
}

function asStringArray(v: unknown, maxItems = 20, maxLen = 240): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const item of v) {
    if (typeof item === 'string') {
      const cleaned = item.trim().slice(0, maxLen);
      if (cleaned) out.push(cleaned);
    }
    if (out.length >= maxItems) break;
  }
  return out;
}

function asOrigin(v: unknown): SourceOrigin {
  return v === 'invented' ? 'invented' : 'source';
}

function normalizePath(p: string): string {
  return p.trim().replace(/^\.?\//, '').replace(/\\/g, '/').replace(/:\d+(?::\d+)?$/, '');
}

function buildTreeLookup(tree: RepoTreeNode[]): Set<string> {
  const set = new Set<string>();
  for (const node of tree) {
    set.add(normalizePath(node.path));
    set.add(normalizePath(node.path).toLowerCase());
  }
  return set;
}

function pathExistsInTree(fileRef: string, lookup: Set<string>): boolean {
  if (!fileRef) return false;
  const norm = normalizePath(fileRef);
  if (!norm) return false;
  if (lookup.has(norm) || lookup.has(norm.toLowerCase())) return true;
  // Also allow directory prefix or wildcard like "src/components/*"
  if (norm.endsWith('/*')) {
    const prefix = norm.slice(0, -1).toLowerCase();
    for (const p of lookup) {
      if (p.startsWith(prefix)) return true;
    }
  }
  return false;
}

export function validateMode(value: unknown): SimulationMode {
  return value === 'deep' ? 'deep' : 'fast';
}

// Validates and normalizes Gemini's raw JSON analysis output instead of blindly casting.
// Also verifies every `fileRef` against the real repository tree (1.6 & Section 5).
export function validateAndNormalizeAnalysis(
  raw: unknown,
  tree: RepoTreeNode[],
  fallbackName = 'Repository'
): RepoAnalysis {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Gemini returned an invalid analysis structure.');
  }

  const obj = raw as Record<string, unknown>;
  const lookup = buildTreeLookup(tree);
  const missingSet = new Set<string>();
  let totalRefs = 0;
  let verifiedRefs = 0;

  const checkRef = (rawRef: string): { ref: string; exists: boolean } => {
    const ref = normalizePath(rawRef).slice(0, 200);
    if (!ref) return { ref: '', exists: false };
    totalRefs += 1;
    const exists = pathExistsInTree(ref, lookup);
    if (exists) verifiedRefs += 1;
    else missingSet.add(ref);
    return { ref, exists };
  };

  const appTypeRaw = asCleanString(obj.appType, 32, 'web-app') as RepoAnalysis['appType'];
  const appType = VALID_APP_TYPES.has(appTypeRaw) ? appTypeRaw : 'web-app';

  const rawNodes = Array.isArray(obj.architectureNodes) ? obj.architectureNodes : [];
  const architectureNodes: ArchitectureNode[] = [];
  for (let i = 0; i < rawNodes.length && architectureNodes.length < 24; i++) {
    const n = rawNodes[i];
    if (!n || typeof n !== 'object') continue;
    const rec = n as Record<string, unknown>;
    const name = asCleanString(rec.name, 120);
    const role = asCleanString(rec.role, 320);
    if (!name || !role) continue;
    const layerRaw = asCleanString(rec.layer, 20, 'logic') as ArchitectureNode['layer'];
    const { ref, exists } = checkRef(asCleanString(rec.fileRef, 200));
    architectureNodes.push({
      id: asCleanString(rec.id, 64, `node-${i + 1}`),
      name,
      layer: VALID_LAYERS.has(layerRaw) ? layerRaw : 'logic',
      role,
      fileRef: ref,
      fileExists: exists,
    });
  }

  const rawFlows = Array.isArray(obj.coreFlows) ? obj.coreFlows : [];
  const coreFlows: CoreFlowStep[] = [];
  for (let i = 0; i < rawFlows.length && coreFlows.length < 16; i++) {
    const f = rawFlows[i];
    if (!f || typeof f !== 'object') continue;
    const rec = f as Record<string, unknown>;
    const title = asCleanString(rec.title, 140);
    const description = asCleanString(rec.description, 360);
    if (!title || !description) continue;
    const orderNum = Number.isInteger(rec.order) ? (rec.order as number) : i + 1;
    const { ref, exists } = checkRef(asCleanString(rec.fileRef, 200));
    coreFlows.push({
      order: orderNum,
      title,
      description,
      fileRef: ref,
      fileExists: exists,
    });
  }

  const rawScreens = Array.isArray(obj.screens) ? obj.screens : [];
  const screens: SpecScreen[] = [];
  for (const s of rawScreens) {
    if (!s || typeof s !== 'object' || screens.length >= 16) continue;
    const rec = s as Record<string, unknown>;
    const name = asCleanString(rec.name, 120);
    const purpose = asCleanString(rec.purpose, 280);
    if (!name) continue;
    const origin = asOrigin(rec.origin);
    const { ref, exists } = checkRef(asCleanString(rec.fileRef, 200));
    screens.push({
      name,
      purpose,
      fileRef: ref,
      origin: ref && !exists ? 'invented' : origin,
      fileExists: exists,
    });
  }

  const rawRoutes = Array.isArray(obj.routes) ? obj.routes : [];
  const routes: SpecRoute[] = [];
  for (const r of rawRoutes) {
    if (!r || typeof r !== 'object' || routes.length >= 24) continue;
    const rec = r as Record<string, unknown>;
    const path = asCleanString(rec.path, 160);
    if (!path) continue;
    const method = asCleanString(rec.method, 16) || undefined;
    const origin = asOrigin(rec.origin);
    const { ref, exists } = checkRef(asCleanString(rec.fileRef, 200));
    routes.push({
      path,
      method,
      purpose: asCleanString(rec.purpose, 240),
      fileRef: ref,
      origin: ref && !exists ? 'invented' : origin,
      fileExists: exists,
    });
  }

  const rawControls = Array.isArray(obj.controls) ? obj.controls : [];
  const controls: SpecControl[] = [];
  for (const c of rawControls) {
    if (!c || typeof c !== 'object' || controls.length >= 28) continue;
    const rec = c as Record<string, unknown>;
    const label = asCleanString(rec.label, 120);
    if (!label) continue;
    const kindRaw = asCleanString(rec.kind, 20, 'button') as SpecControl['kind'];
    const origin = asOrigin(rec.origin);
    const { ref, exists } = checkRef(asCleanString(rec.fileRef, 200));
    controls.push({
      label,
      kind: VALID_CONTROL_KINDS.has(kindRaw) ? kindRaw : 'button',
      action: asCleanString(rec.action, 240),
      fileRef: ref,
      origin: ref && !exists ? 'invented' : origin,
      fileExists: exists,
    });
  }

  const rawStates = Array.isArray(obj.states) ? obj.states : [];
  const states: SpecState[] = [];
  for (const st of rawStates) {
    if (!st || typeof st !== 'object' || states.length >= 16) continue;
    const rec = st as Record<string, unknown>;
    const name = asCleanString(rec.name, 60);
    if (!name) continue;
    const origin = asOrigin(rec.origin);
    const { ref, exists } = checkRef(asCleanString(rec.fileRef, 200));
    states.push({
      name,
      description: asCleanString(rec.description, 240),
      fileRef: ref,
      origin: ref && !exists ? 'invented' : origin,
      fileExists: exists,
    });
  }

  const rawShapes = Array.isArray(obj.dataShapes) ? obj.dataShapes : [];
  const dataShapes: SpecDataShape[] = [];
  for (const d of rawShapes) {
    if (!d || typeof d !== 'object' || dataShapes.length >= 16) continue;
    const rec = d as Record<string, unknown>;
    const name = asCleanString(rec.name, 100);
    if (!name) continue;
    const origin = asOrigin(rec.origin);
    const { ref, exists } = checkRef(asCleanString(rec.fileRef, 200));
    dataShapes.push({
      name,
      fields: asStringArray(rec.fields, 16, 100),
      fileRef: ref,
      origin: ref && !exists ? 'invented' : origin,
      fileExists: exists,
    });
  }

  const entryPoints = asStringArray(obj.entryPoints, 12, 200).map((ep) => normalizePath(ep));

  return {
    appName: asCleanString(obj.appName, 120, fallbackName),
    tagline: asCleanString(obj.tagline, 220, 'Repository analysis'),
    summary: asCleanString(obj.summary, 1200, ''),
    appType,
    techStack: asStringArray(obj.techStack, 20, 60),
    entryPoints,
    architectureNodes,
    coreFlows,
    simulatedFeatures: asStringArray(obj.simulatedFeatures, 20, 180),
    keyInsights: asStringArray(obj.keyInsights, 16, 320),
    refinementSuggestions: asStringArray(obj.refinementSuggestions, 8, 160),
    screens,
    routes,
    controls,
    states,
    dataShapes,
    omittedCapabilities: asStringArray(obj.omittedCapabilities, 16, 180),
    verifiedFileRefs: verifiedRefs,
    totalFileRefs: totalRefs,
    missingFileRefs: Array.from(missingSet).slice(0, 20),
  };
}

// Strict runtime sanitizer for client-sent fallback snapshot (only used when the
// server-side session cache expired after restart or reopening IndexedDB history).
export function validateClientSnapshot(raw: unknown): RepoSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const m = obj.metadata as Record<string, unknown> | undefined;
  if (!m || typeof m !== 'object') return null;

  const owner = asCleanString(m.owner, 100);
  const name = asCleanString(m.name, 120);
  const fullName = asCleanString(m.fullName, 220);
  if (!owner || !name || !fullName) return null;

  const metadata: RepoMetadata = {
    owner,
    name,
    fullName,
    description: asCleanString(m.description, 600, 'Public GitHub repository'),
    stars: Number.isFinite(m.stars) ? Number(m.stars) : 0,
    forks: Number.isFinite(m.forks) ? Number(m.forks) : 0,
    openIssues: Number.isFinite(m.openIssues) ? Number(m.openIssues) : 0,
    language: asCleanString(m.language, 60, 'Code'),
    topics: asStringArray(m.topics, 12, 50),
    defaultBranch: asCleanString(m.defaultBranch, 120, 'main'),
    license: typeof m.license === 'string' ? m.license.slice(0, 60) : null,
    htmlUrl: /^https:\/\/github\.com\//i.test(String(m.htmlUrl || ''))
      ? String(m.htmlUrl).slice(0, 300)
      : `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`,
    homepage: typeof m.homepage === 'string' && /^https?:\/\//i.test(m.homepage)
      ? m.homepage.slice(0, 300)
      : null,
    pushedAt: asCleanString(m.pushedAt, 40, ''),
    sizeKb: Number.isFinite(m.sizeKb) ? Number(m.sizeKb) : 0,
  };

  const tree: RepoTreeNode[] = Array.isArray(obj.tree)
    ? obj.tree
        .filter((n): n is Record<string, unknown> => Boolean(n && typeof n === 'object' && typeof (n as Record<string, unknown>).path === 'string'))
        .slice(0, 350)
        .map((n) => ({
          path: asCleanString(n.path, 260),
          type: n.type === 'tree' ? 'tree' : 'blob',
          size: typeof n.size === 'number' && Number.isFinite(n.size) ? n.size : undefined,
        }))
    : [];

  let totalFileChars = 0;
  const maxFallbackTotal = 80_000;
  const keyFiles = Array.isArray(obj.keyFiles)
    ? obj.keyFiles
        .filter((f): f is Record<string, unknown> => Boolean(f && typeof f === 'object' && typeof (f as Record<string, unknown>).path === 'string' && typeof (f as Record<string, unknown>).content === 'string'))
        .slice(0, 20)
        .map((f) => {
          const remaining = Math.max(0, maxFallbackTotal - totalFileChars);
          const content = String(f.content).slice(0, Math.min(12_000, remaining));
          totalFileChars += content.length;
          return {
            path: asCleanString(f.path, 260),
            content,
            size: content.length,
            truncated: Boolean(f.truncated) || content.length < String(f.content).length,
          };
        })
        .filter((f) => f.content.length > 0)
    : [];

  const languages: Record<string, number> = {};
  if (obj.languages && typeof obj.languages === 'object') {
    for (const [k, v] of Object.entries(obj.languages as Record<string, unknown>).slice(0, 12)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        languages[k.slice(0, 40)] = v;
      }
    }
  }

  return {
    metadata,
    tree,
    treeTruncated: Boolean(obj.treeTruncated),
    keyFiles,
    languages,
    fetchedAt: asCleanString(obj.fetchedAt, 40, new Date().toISOString()),
    commitSha: asCleanString(obj.commitSha, 64) || undefined,
  };
}

export function validateClientAnalysis(raw: unknown, tree: RepoTreeNode[]): RepoAnalysis | null {
  try {
    return validateAndNormalizeAnalysis(raw, tree);
  } catch {
    return null;
  }
}
