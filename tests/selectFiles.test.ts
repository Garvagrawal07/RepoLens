import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateBudget,
  computeFilePriority,
  discoverEntryPoints,
  extractImportSpecifiers,
  extractSmartExcerpt,
  parsePackageJsonEntries,
  resolveImportPath,
} from '../server/selectFiles.ts';
import type { RepoTreeNode } from '../shared/types.ts';

test('extractImportSpecifiers captures ESM, CJS, dynamic, CSS, and HTML references', () => {
  const tsCode = `
    import React from 'react';
    import { PreviewPane } from './components/PreviewPane.tsx';
    export { helper } from '@/lib/helper';
    const mod = require('../shared/types');
    const lazy = import('./views/Lazy');
  `;
  const specs = extractImportSpecifiers(tsCode, 'src/App.tsx');
  assert.ok(specs.includes('./components/PreviewPane.tsx'));
  assert.ok(specs.includes('@/lib/helper'));
  assert.ok(specs.includes('../shared/types'));
  assert.ok(specs.includes('./views/Lazy'));

  const htmlSpecs = extractImportSpecifiers(
    '<html><head><link rel="stylesheet" href="/src/index.css"></head><script type="module" src="/src/main.tsx"></script></html>',
    'index.html'
  );
  assert.deepEqual(htmlSpecs.sort(), ['/src/index.css', '/src/main.tsx'].sort());
});

test('resolveImportPath resolves relative paths, aliases, extensions, and index files', () => {
  const treeSet = new Set([
    'src/App.tsx',
    'src/components/Header.tsx',
    'src/lib/utils/index.ts',
    'shared/types.ts',
  ]);
  assert.equal(resolveImportPath('./components/Header', 'src/App.tsx', treeSet), 'src/components/Header.tsx');
  assert.equal(resolveImportPath('@/lib/utils', 'src/App.tsx', treeSet), 'src/lib/utils/index.ts');
  assert.equal(resolveImportPath('../shared/types', 'src/App.tsx', treeSet), 'shared/types.ts');
  assert.equal(resolveImportPath('react', 'src/App.tsx', treeSet), null);
});

test('parsePackageJsonEntries extracts main and local script targets', () => {
  const pkg = JSON.stringify({
    main: './src/index.js',
    scripts: { dev: 'tsx server.ts', build: 'vite build' },
  });
  const treeSet = new Set(['src/index.js', 'server.ts', 'vite.config.ts']);
  const entries = parsePackageJsonEntries(pkg, treeSet);
  assert.ok(entries.includes('src/index.js'));
  assert.ok(entries.includes('server.ts'));
});

test('extractSmartExcerpt preserves exports, types, routes, and JSX even in large files', () => {
  const big = [
    "import express from 'express';",
    'export interface Item { id: string; name: string; }',
    ...Array.from({ length: 120 }, (_, i) => `  const fillerLine_${i} = ${i} * 2 + " padding comment";`),
    "app.get('/api/items', (req, res) => res.json([]));",
    'export function DashboardView() {',
    '  return (',
    '    <button onClick={save}>Save Changes</button>',
    '  );',
    '}',
  ].join('\n');

  const res = extractSmartExcerpt(big, 'src/Dashboard.tsx', 650);
  assert.ok(res.excerpted);
  assert.ok(res.text.includes('export interface Item'));
  assert.ok(res.text.includes("app.get('/api/items'"));
  assert.ok(res.text.includes('export function DashboardView'));
  assert.ok(res.text.length <= 720);
});

test('allocateBudget ensures every component imported by App.tsx reaches the model', () => {
  const candidates = [
    { path: 'tsconfig.json', content: '{}'.repeat(400), priority: computeFilePriority('tsconfig.json', 0), distance: 0, fullLength: 800 },
    { path: 'src/App.tsx', content: 'export default function App() {}\n'.repeat(600), priority: computeFilePriority('src/App.tsx', 0), distance: 0, fullLength: 19_200 },
    { path: 'src/components/PreviewPane.tsx', content: 'export function PreviewPane() {}\n'.repeat(250), priority: computeFilePriority('src/components/PreviewPane.tsx', 1), distance: 1, fullLength: 8_250 },
    { path: 'src/components/FileExplorer.tsx', content: 'export function FileExplorer() {}\n'.repeat(200), priority: computeFilePriority('src/components/FileExplorer.tsx', 1), distance: 1, fullLength: 6_800 },
    { path: 'src/components/ArchitectureView.tsx', content: 'export function ArchitectureView() {}\n'.repeat(200), priority: computeFilePriority('src/components/ArchitectureView.tsx', 1), distance: 1, fullLength: 7_600 },
    { path: 'server/gemini.ts', content: 'export async function analyzeRepository() {}\n'.repeat(220), priority: computeFilePriority('server/gemini.ts', 1), distance: 1, fullLength: 9_900 },
  ];

  const allocated = allocateBudget(candidates, 24_000);
  const paths = new Set(allocated.map((f) => f.path));

  assert.ok(paths.has('src/App.tsx'));
  assert.ok(paths.has('src/components/PreviewPane.tsx'));
  assert.ok(paths.has('src/components/FileExplorer.tsx'));
  assert.ok(paths.has('src/components/ArchitectureView.tsx'));
  assert.ok(paths.has('server/gemini.ts'));

  const totalUsed = allocated.reduce((sum, f) => sum + f.content.length, 0);
  assert.ok(totalUsed <= 25_000);
});

test('discoverEntryPoints includes core app files and styles ahead of tests', () => {
  const tree: RepoTreeNode[] = [
    { path: 'index.html', type: 'blob' },
    { path: 'src/main.tsx', type: 'blob' },
    { path: 'src/App.tsx', type: 'blob' },
    { path: 'src/index.css', type: 'blob' },
    { path: 'tests/app.test.ts', type: 'blob' },
    { path: 'server.ts', type: 'blob' },
  ];
  const entries = discoverEntryPoints(tree);
  assert.ok(entries.includes('index.html'));
  assert.ok(entries.includes('src/main.tsx'));
  assert.ok(entries.includes('src/App.tsx'));
  assert.ok(entries.includes('src/index.css'));
  assert.ok(entries.includes('server.ts'));
  assert.ok(!entries.includes('tests/app.test.ts'));
});
