import test from 'node:test';
import assert from 'node:assert/strict';
import { REPO_BENCHMARKS, scoreSimulationAgainstBenchmark } from './benchmark.ts';

test('benchmark suite defines checklists for 6 representative repositories', () => {
  assert.equal(REPO_BENCHMARKS.length, 6);
  for (const b of REPO_BENCHMARKS) {
    assert.ok(b.expectedScreens.length >= 2);
    assert.ok(b.expectedControls.length >= 3);
    assert.ok(b.expectedRoutesOrApis.length >= 2);
  }
});

test('scoreSimulationAgainstBenchmark scores matching items accurately', () => {
  const chalk = REPO_BENCHMARKS.find((b) => b.repo === 'chalk/chalk')!;
  const html = `
    <!doctype html><html><body>
      <h1>Chalk Playground</h1>
      <div class="output">chalk.red('Hi')</div>
      <button>bold</button><button>italic</button><button>underline</button>
      <select><option>color</option></select><button>reset</button>
    </body></html>
  `;
  const score = scoreSimulationAgainstBenchmark(html, {
    summary: 'Interactive chalk.bg simulator',
    screens: [],
    controls: [],
    routes: [],
  }, chalk);

  assert.equal(score.itemsFound, score.itemsExpected);
  assert.equal(score.score, 1);
  assert.deepEqual(score.missing, []);
});
