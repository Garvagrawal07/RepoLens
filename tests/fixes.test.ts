import test from 'node:test';
import assert from 'node:assert/strict';
import { formatGeminiError } from '../server/gemini.ts';
import { fetchGitHubRepository } from '../server/github.ts';
import { extractHtmlDocument } from '../server/html.ts';
import { readTextCapped } from '../server/readText.ts';
import { limitTree } from '../server/tree.ts';
import { withCsp, withPreviewSandbox } from '../src/lib/sandbox.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const meta = { owner: { login: 'o' }, name: 'r', full_name: 'o/r', default_branch: 'main' };

for (const status of [403, 404]) {
  test(`GitHub tree HTTP ${status} is not reported as a Gemini error`, async (t) => {
    t.mock.method(globalThis, 'fetch', async (url: string) =>
      url.includes('/git/trees/') ? json({}, status) : json(meta));
    const err = await fetchGitHubRepository('o/r').catch((e) => e);
    assert.match(formatGeminiError(err), new RegExp(`file tree.*HTTP ${status}`));
  });
}

test('GitHub API retries unauthenticated on HTTP 401 when GITHUB_TOKEN is invalid', async (t) => {
  const prev = process.env.GITHUB_TOKEN;
  process.env.GITHUB_TOKEN = 'invalid-expired-token';
  t.after(() => {
    if (prev === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = prev;
  });

  let sawUnauth = false;
  t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
    if (auth) return json({ message: 'Bad credentials' }, 401);
    sawUnauth = true;
    if (url.includes('/git/trees/')) return json({ tree: [] });
    if (url.includes('/languages')) return json({});
    return json(meta);
  });

  const snap = await fetchGitHubRepository('o/r');
  assert.equal(snap.metadata.fullName, 'o/r');
  assert.ok(sawUnauth);
});

test('Gemini errors are still translated', () => {
  assert.match(formatGeminiError(new Error('429 RESOURCE_EXHAUSTED')), /rate limit/);
});

const doc = '<!doctype html><html><head><title>x</title></head><script>const a="```js", c="```";</script></html>';

test('backticks inside the document are kept', () => {
  assert.equal(extractHtmlDocument(doc), doc);
});

test('fences and commentary around the document are removed', () => {
  assert.equal(extractHtmlDocument(`Here you go:\n\`\`\`html\n${doc}\n\`\`\`\nEnjoy`), doc);
});

test('cut-off or non-HTML output is rejected', () => {
  for (const bad of ['<!doctype html><body><scr', '<div>hi</div>', '']) {
    assert.throws(() => extractHtmlDocument(bad), /incomplete/);
  }
});

test('a trimmed tree keeps every top-level folder', () => {
  const tree = [
    { path: 'a', type: 'tree' as const },
    ...Array.from({ length: 500 }, (_, i) => ({ path: `a/f${i}.ts`, type: 'blob' as const })),
    { path: 'z', type: 'tree' as const },
  ];
  const out = limitTree(tree, 350);
  assert.equal(out.length, 350);
  assert.equal(out[0].path, 'a');
  assert.equal(out.at(-1)?.path, 'z');
});

test('a large file stops downloading at the limit', async () => {
  let cancelled = false;
  const body = new ReadableStream({
    pull: (c) => c.enqueue(new TextEncoder().encode('x'.repeat(1000))),
    cancel: () => { cancelled = true; },
  });
  const out = await readTextCapped(new Response(body), 2500);
  assert.equal(out.text.length, 2500);
  assert.ok(out.truncated && cancelled);
});

test('a small file is returned whole', async () => {
  assert.deepEqual(await readTextCapped(new Response('héllo'), 5), { text: 'héllo', truncated: false });
});

test('withCsp injects strict CSP meta tag first and strips permissive existing CSP tags', () => {
  const malicious = '<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src * \'unsafe-eval\'"><title>x</title></head><body>ok</body></html>';
  const secured = withCsp(malicious);
  const matches = secured.match(/http-equiv="Content-Security-Policy"/gi) ?? [];
  assert.equal(matches.length, 1);
  assert.ok(secured.includes("default-src 'none'"));
  assert.ok(!secured.includes("default-src *"));
  assert.equal(withCsp(secured).match(/http-equiv="Content-Security-Policy"/gi)?.length, 1);
});

test('withPreviewSandbox places strict CSP ahead of runtime bridge script', () => {
  const wrapped = withPreviewSandbox(doc);
  const cspIdx = wrapped.indexOf("default-src 'none'");
  const bridgeIdx = wrapped.indexOf('repolens-runtime-error');
  assert.ok(cspIdx > 0 && bridgeIdx > cspIdx);
});
