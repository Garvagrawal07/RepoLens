import test from 'node:test';
import assert from 'node:assert/strict';
import { readPostSse } from '../src/lib/sse.ts';

test('readPostSse reassembles events split across arbitrary stream chunks and trailing buffer', async (t) => {
  const chunks = [
    'data: {"type":"sta',
    'tus","message":"hi"}\n\n',
    'data: {"type":"progress","charsGenerated":420}\n\n',
    'data: {"type":"complete"}',
  ];

  t.mock.method(globalThis, 'fetch', async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        for (const c of chunks) controller.enqueue(encoder.encode(c));
        controller.close();
      },
    });
    return new Response(stream, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
    });
  });

  const events: Array<{ type: string; charsGenerated?: number }> = [];
  await readPostSse<{ type: string; charsGenerated?: number }>(
    '/api/repo/build',
    { repoUrl: 'o/r' },
    (ev) => events.push(ev)
  );

  assert.deepEqual(
    events.map((e) => e.type),
    ['status', 'progress', 'complete']
  );
  assert.equal(events[1].charsGenerated, 420);
});

test('readPostSse surfaces JSON error messages on non-200 responses', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    new Response(JSON.stringify({ error: 'Rate limit exceeded.' }), { status: 429 })
  );

  await assert.rejects(
    () => readPostSse('/api/repo/build', { repoUrl: 'o/r' }, () => {}),
    /Rate limit exceeded\./
  );
});
