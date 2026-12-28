import test from 'node:test';
import assert from 'node:assert/strict';
import { parseGitHubUrl } from '../server/github.ts';
import { applyHtmlPatches } from '../server/html.ts';
import { validateAndNormalizeAnalysis } from '../server/validation.ts';
import { verifySimulationHtml } from '../server/verifyHtml.ts';
import type { RepoTreeNode } from '../shared/types.ts';

test('parseGitHubUrl handles shorthand, full URL, .git suffix, and branch trees', () => {
  assert.deepEqual(parseGitHubUrl('vercel/swr'), { owner: 'vercel', repo: 'swr', branch: undefined });
  assert.deepEqual(parseGitHubUrl('https://github.com/chalk/chalk.git'), { owner: 'chalk', repo: 'chalk', branch: undefined });
  assert.deepEqual(parseGitHubUrl('https://github.com/org/repo/tree/feat/ui'), { owner: 'org', repo: 'repo', branch: 'feat/ui' });
  assert.throws(() => parseGitHubUrl('https://gitlab.com/org/repo'), /github\.com/);
  assert.throws(() => parseGitHubUrl(''), /enter a public GitHub/);
});

test('validateAndNormalizeAnalysis checks fileRef existence and downgrades unverified origins', () => {
  const tree: RepoTreeNode[] = [
    { path: 'src/App.tsx', type: 'blob' },
    { path: 'server.ts', type: 'blob' },
  ];

  const analysis = validateAndNormalizeAnalysis({
    appName: 'Demo App',
    tagline: 'Test',
    summary: 'Summary',
    appType: 'web-app',
    techStack: ['React'],
    entryPoints: ['src/App.tsx'],
    architectureNodes: [
      { id: 'n1', name: 'App', layer: 'ui', role: 'Root', fileRef: 'src/App.tsx' },
      { id: 'n2', name: 'Ghost', layer: 'logic', role: 'Missing', fileRef: 'src/does-not-exist.ts' },
    ],
    coreFlows: [],
    simulatedFeatures: ['Preview'],
    keyInsights: [],
    refinementSuggestions: [],
    screens: [
      { name: 'Home', purpose: 'Start', fileRef: 'src/App.tsx', origin: 'source' },
      { name: 'Fake', purpose: 'Invented', fileRef: 'src/fake.tsx', origin: 'source' },
    ],
    routes: [
      { path: '/api/health', method: 'GET', purpose: 'Health', fileRef: 'server.ts', origin: 'source' },
    ],
    controls: [
      { label: 'Simulate', kind: 'button', action: 'Run build', fileRef: 'src/App.tsx', origin: 'source' },
    ],
    states: [],
    dataShapes: [],
    omittedCapabilities: ['Real backend database'],
  }, tree);

  assert.equal(analysis.verifiedFileRefs, 4);
  assert.equal(analysis.totalFileRefs, 6);
  assert.deepEqual(analysis.missingFileRefs?.sort(), ['src/does-not-exist.ts', 'src/fake.tsx'].sort());
  // Missing fileRef automatically downgraded from 'source' to 'invented'
  assert.equal(analysis.screens[1].origin, 'invented');
  assert.equal(analysis.screens[0].fileExists, true);
  assert.equal(analysis.architectureNodes[1].fileExists, false);
});

test('applyHtmlPatches updates uniquely matched snippets cleanly and rejects ambiguous matches', () => {
  const html = '<!doctype html><html><head><title>App</title></head><body><h1>Hello</h1><button>Go</button></body></html>';
  const patched = applyHtmlPatches(html, [
    { find: '<h1>Hello</h1>', replace: '<h1>Updated</h1>' },
  ]);
  assert.equal(patched.ok, true);
  assert.ok(patched.html.includes('<h1>Updated</h1>'));

  const ambiguous = applyHtmlPatches('<!doctype html><html><body><p>x</p><p>x</p></body></html>', [
    { find: '<p>x</p>', replace: '<p>y</p>' },
  ]);
  assert.equal(ambiguous.ok, false);
  assert.match(ambiguous.failedReason || '', /multiple/);
});

test('verifySimulationHtml catches script syntax errors, sandbox violations, and tracks control coverage', () => {
  const broken = '<!doctype html><html><body><button>Save</button><script>function broken( {</script></body></html>';
  const r1 = verifySimulationHtml(broken);
  assert.equal(r1.ok, false);
  assert.ok(r1.syntaxErrors.length > 0);

  const unsafe = '<!doctype html><html><body><button>Go</button><script>localStorage.setItem("a","1"); fetch("https://evil.example");</script></body></html>';
  const r2 = verifySimulationHtml(unsafe);
  assert.equal(r2.ok, false);
  assert.ok(r2.sandboxViolations.length >= 2);

  const clean = '<!doctype html><html><body><button>Search Repos</button><input placeholder="Filter"><script>const ok = true;</script></body></html>';
  const analysis = validateAndNormalizeAnalysis({
    appName: 'App',
    tagline: 't',
    summary: 's',
    appType: 'web-app',
    techStack: [],
    entryPoints: [],
    architectureNodes: [],
    coreFlows: [],
    simulatedFeatures: [],
    keyInsights: [],
    refinementSuggestions: [],
    screens: [],
    routes: [],
    controls: [
      { label: 'Search Repos', kind: 'button', action: 'Search', fileRef: '', origin: 'source' },
      { label: 'Filter', kind: 'input', action: 'Filter list', fileRef: '', origin: 'source' },
    ],
    states: [],
    dataShapes: [],
    omittedCapabilities: [],
  }, []);
  const r3 = verifySimulationHtml(clean, analysis);
  assert.equal(r3.ok, true);
  assert.equal(r3.matchedControls, 2);
  assert.equal(r3.controlCoverage, 1);
});
