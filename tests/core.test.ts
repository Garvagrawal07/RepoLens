import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchGitHubRepository, fetchRawRepoFile } from '../server/github.ts';
import { withCsp } from '../src/lib/sandbox.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const meta = { owner: { login: 'o' }, name: 'r', full_name: 'o/r', default_branch: 'main' };

function mockGitHub(t: test.TestContext, treeStatus: (branch: string) => number) {
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const tree = input.match(/git\/trees\/([^?]+)/);
    if (tree) return json({ tree: [] }, treeStatus(decodeURIComponent(tree[1])));
    return json(input.endsWith('/languages') ? {} : meta);
  });
}

test('folder URL falls back to the real branch', async (t) => {
  mockGitHub(t, (b) => (b === 'main' ? 200 : 404));
  const snap = await fetchGitHubRepository('https://github.com/o/r/tree/main/src');
  assert.equal(snap.metadata.defaultBranch, 'main');
});

test('branch names with slashes are kept', async (t) => {
  mockGitHub(t, (b) => (b === 'feat/x' ? 200 : 404));
  const snap = await fetchGitHubRepository('https://github.com/o/r/tree/feat/x');
  assert.equal(snap.metadata.defaultBranch, 'feat/x');
});

test('a failed tree fetch is an error', async (t) => {
  mockGitHub(t, () => 500);
  await assert.rejects(fetchGitHubRepository('o/r'), /file tree/);
});

test('path traversal in branch is rejected', async () => {
  await assert.rejects(fetchRawRepoFile('o', 'r', '../../x/y/main', 'f'), /Invalid branch/);
});

test('CSP comes before generated markup', () => {
  const out = withCsp('<!DOCTYPE html><html><script>1</script></html>');
  assert.ok(out.indexOf('Content-Security-Policy') < out.indexOf('<script>'));
});
