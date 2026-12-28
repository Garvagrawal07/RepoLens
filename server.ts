import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { fetchGitHubRepositoryWithGraph, fetchRawRepoFile, parseGitHubUrl } from './server/github.ts';
import {
  analyzeRepository,
  askRepository,
  formatGeminiError,
  generateSimulationStream,
  refineSimulation,
  researchRepositoryWithSearch,
} from './server/gemini.ts';
import { rateLimit } from './server/rateLimit.ts';
import {
  createRepoSession,
  getRepoSession,
  updateRepoSessionAnalysis,
} from './server/sessions.ts';
import {
  validateClientAnalysis,
  validateClientSnapshot,
  validateMode,
} from './server/validation.ts';
import type {
  BuildStreamEvent,
  RepoAnalysis,
  RepoSnapshot,
  ResearchStreamEvent,
  SimulationMode,
} from './shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT =
  process.env.NODE_ENV === 'production'
    ? Number(process.env.PORT) || 3000
    : 3000;

app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));

// Baseline security headers (avoid X-Frame-Options so AI Studio preview iframe works cleanly)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Content-Security-Policy', "frame-src 'self'");
  next();
});

function writeSse(res: Response, payload: BuildStreamEvent | ResearchStreamEvent): void {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

// Aborts when the client disconnects before the response has finished.
// (req 'close' fires as soon as the body is read in Node 22, so it cannot be used.)
function abortOnDisconnect(res: Response): AbortController {
  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });
  return controller;
}

const aiLimit = rateLimit(18, 10 * 60_000);
const fileLimit = rateLimit(150, 10 * 60_000);
const MAX_HTML_CHARS = 180_000;

function initSse(res: Response): void {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
}

// Resolves trusted repository context from the server session store first;
// falls back strictly to schema-validated, size-capped client context only
// when reopening saved IndexedDB history after a server restart.
function resolveSessionContext(body: Record<string, unknown>): {
  snapshot: RepoSnapshot;
  analysis: RepoAnalysis;
  rawFiles: Map<string, string>;
  mode: SimulationMode;
  sessionId: string | null;
} | null {
  const stored = getRepoSession(body.sessionId);
  if (stored?.analysis) {
    return {
      snapshot: stored.snapshot,
      analysis: stored.analysis,
      rawFiles: stored.rawFiles,
      mode: validateMode(body.mode ?? stored.mode),
      sessionId: stored.id,
    };
  }

  const fallbackSnapshot = validateClientSnapshot(body.snapshot);
  if (!fallbackSnapshot) return null;
  const fallbackAnalysis = validateClientAnalysis(body.analysis, fallbackSnapshot.tree);
  if (!fallbackAnalysis) return null;

  const rawFiles = new Map<string, string>();
  for (const f of fallbackSnapshot.keyFiles) {
    rawFiles.set(f.path, f.content);
  }
  return {
    snapshot: fallbackSnapshot,
    analysis: fallbackAnalysis,
    rawFiles,
    mode: validateMode(body.mode),
    sessionId: null,
  };
}

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

app.post('/api/repo/build', aiLimit, async (req: Request, res: Response) => {
  const repoUrl = typeof req.body?.repoUrl === 'string' ? req.body.repoUrl.trim() : '';
  const mode = validateMode(req.body?.mode);
  if (!repoUrl) {
    res.status(400).json({ error: 'Please provide a GitHub repository URL.' });
    return;
  }

  initSse(res);
  const controller = abortOnDisconnect(res);
  const { signal } = controller;

  let sessionId: string | null = null;
  let analysisDone = false;

  try {
    const parsed = parseGitHubUrl(repoUrl);
    if (!signal.aborted) {
      writeSse(res, {
        type: 'status',
        stage: 'fetching',
        mode,
        message: `Scanning entry points and import graph for ${parsed.owner}/${parsed.repo}...`,
      });
    }

    const { snapshot, rawFiles } = await fetchGitHubRepositoryWithGraph(repoUrl, mode);
    if (signal.aborted) {
      res.end();
      return;
    }

    const session = createRepoSession(snapshot, rawFiles, mode);
    sessionId = session.id;

    writeSse(res, { type: 'snapshot', snapshot, sessionId, mode });

    // Phase 1.2: Analyze FIRST so the simulator receives a verified specification checklist.
    writeSse(res, {
      type: 'status',
      stage: 'analyzing',
      mode,
      message: `Analyzing ${snapshot.keyFiles.length} source files into a verified spec (${mode === 'deep' ? 'Deep' : 'Fast'} mode)...`,
    });

    const analysis = await analyzeRepository(snapshot, mode, signal);
    if (signal.aborted) {
      res.end();
      return;
    }

    updateRepoSessionAnalysis(session.id, analysis);
    analysisDone = true;
    writeSse(res, { type: 'analysis', analysis, sessionId, mode });

    writeSse(res, {
      type: 'status',
      stage: 'generating',
      mode,
      message: `Generating interactive ${analysis.appType.replace('-', ' ')} simulation from ${analysis.controls.length} spec controls...`,
    });

    try {
      const simulation = await generateSimulationStream(
        snapshot,
        analysis,
        mode,
        (charsGenerated) => {
          if (!signal.aborted) {
            writeSse(res, { type: 'progress', stage: 'generating', charsGenerated });
          }
        },
        (stage, message) => {
          if (!signal.aborted) {
            writeSse(res, { type: 'status', stage, mode, message });
          }
        },
        signal
      );

      if (signal.aborted) {
        res.end();
        return;
      }

      writeSse(res, { type: 'simulation', simulation, sessionId, mode });
      writeSse(res, { type: 'complete', sessionId, mode });
    } catch (simErr) {
      // Phase 2.4: Keep the completed snapshot + analysis and allow retrying only the simulation!
      if (!signal.aborted) {
        writeSse(res, {
          type: 'simulation_error',
          stage: 'generating',
          sessionId,
          mode,
          error: formatGeminiError(simErr),
        });
      }
    }
  } catch (err) {
    if (!signal.aborted) {
      if (analysisDone) {
        writeSse(res, {
          type: 'simulation_error',
          stage: 'generating',
          sessionId: sessionId ?? undefined,
          mode,
          error: formatGeminiError(err),
        });
      } else {
        writeSse(res, {
          type: 'error',
          error: formatGeminiError(err),
        });
      }
    }
    controller.abort();
  } finally {
    res.end();
  }
});

app.post('/api/repo/retry-simulation', aiLimit, async (req: Request, res: Response) => {
  const ctx = resolveSessionContext((req.body ?? {}) as Record<string, unknown>);
  if (!ctx) {
    res.status(400).json({ error: 'Repository analysis session expired. Please re-analyze the repository.' });
    return;
  }

  initSse(res);
  const controller = abortOnDisconnect(res);
  const { signal } = controller;

  try {
    writeSse(res, {
      type: 'status',
      stage: 'generating',
      mode: ctx.mode,
      message: `Retrying interactive simulation for ${ctx.analysis.appName} (${ctx.mode === 'deep' ? 'Deep' : 'Fast'} mode)...`,
    });

    const simulation = await generateSimulationStream(
      ctx.snapshot,
      ctx.analysis,
      ctx.mode,
      (charsGenerated) => {
        if (!signal.aborted) {
          writeSse(res, { type: 'progress', stage: 'generating', charsGenerated });
        }
      },
      (stage, message) => {
        if (!signal.aborted) {
          writeSse(res, { type: 'status', stage, mode: ctx.mode, message });
        }
      },
      signal
    );

    if (!signal.aborted) {
      writeSse(res, { type: 'simulation', simulation, sessionId: ctx.sessionId ?? undefined, mode: ctx.mode });
      writeSse(res, { type: 'complete', sessionId: ctx.sessionId ?? undefined, mode: ctx.mode });
    }
  } catch (err) {
    if (!signal.aborted) {
      writeSse(res, {
        type: 'simulation_error',
        stage: 'generating',
        error: formatGeminiError(err),
      });
    }
  } finally {
    res.end();
  }
});

app.get('/api/repo/file', fileLimit, async (req: Request, res: Response) => {
  const owner = typeof req.query.owner === 'string' ? req.query.owner.trim() : '';
  const repo = typeof req.query.repo === 'string' ? req.query.repo.trim() : '';
  const branch = typeof req.query.branch === 'string' ? req.query.branch.trim() : 'main';
  const filePath = typeof req.query.path === 'string' ? req.query.path.trim() : '';
  const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId.trim() : '';

  if (!owner || !repo || !filePath) {
    res.status(400).json({ error: 'Missing required file parameters (owner, repo, path).' });
    return;
  }

  // Serve full cached raw file from the active session when available (saves GitHub quota)
  if (sessionId) {
    const session = getRepoSession(sessionId);
    if (
      session &&
      session.snapshot.metadata.owner.toLowerCase() === owner.toLowerCase() &&
      session.snapshot.metadata.name.toLowerCase() === repo.toLowerCase() &&
      session.rawFiles.has(filePath)
    ) {
      const content = session.rawFiles.get(filePath)!;
      res.json({
        path: filePath,
        content,
        size: content.length,
        truncated: content.length >= 60_000 && content.includes('... [truncated]'),
        fullLength: content.length,
      });
      return;
    }
  }

  try {
    const file = await fetchRawRepoFile(owner, repo, branch, filePath, 120_000);
    res.json(file);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to fetch file.';
    res.status(502).json({ error: message });
  }
});

app.post('/api/repo/refine', aiLimit, async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const currentHtml = typeof body.currentHtml === 'string' ? body.currentHtml : '';
  const instruction = typeof body.instruction === 'string' ? body.instruction.trim() : '';

  if (!currentHtml || !instruction) {
    res.status(400).json({ error: 'Missing simulation content or refinement instruction.' });
    return;
  }

  if (currentHtml.length > MAX_HTML_CHARS) {
    res.status(413).json({ error: 'This simulation is too large to refine. Rebuild it and try again.' });
    return;
  }

  const ctx = resolveSessionContext(body);
  if (!ctx) {
    res.status(400).json({ error: 'Missing or expired repository context. Please re-analyze the repository.' });
    return;
  }

  const { signal } = abortOnDisconnect(res);
  try {
    const updated = await refineSimulation(
      currentHtml,
      instruction.slice(0, 1400),
      ctx.snapshot,
      ctx.analysis,
      ctx.mode,
      signal
    );
    if (!signal.aborted && !res.headersSent) res.json(updated);
  } catch (err) {
    if (!signal.aborted && !res.headersSent) res.status(502).json({ error: formatGeminiError(err) });
  }
});

app.post('/api/repo/ask', aiLimit, async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const question = typeof body.question === 'string' ? body.question.trim() : '';
  if (!question) {
    res.status(400).json({ error: 'Please enter a question about the repository.' });
    return;
  }

  const ctx = resolveSessionContext(body);
  if (!ctx) {
    res.status(400).json({ error: 'Missing or expired repository context. Please re-analyze the repository.' });
    return;
  }

  const { signal } = abortOnDisconnect(res);
  try {
    const result = await askRepository(question.slice(0, 800), ctx.snapshot, ctx.analysis, ctx.rawFiles, signal);
    if (!signal.aborted && !res.headersSent) res.json(result);
  } catch (err) {
    if (!signal.aborted && !res.headersSent) res.status(502).json({ error: formatGeminiError(err) });
  }
});

app.post('/api/repo/research', aiLimit, async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const focusQuery = typeof body.focusQuery === 'string' ? body.focusQuery.trim().slice(0, 400) : undefined;
  const ctx = resolveSessionContext(body);

  if (!ctx) {
    res.status(400).json({ error: 'Analyze a repository before running web research.' });
    return;
  }

  initSse(res);
  const controller = abortOnDisconnect(res);
  const { signal } = controller;

  try {
    writeSse(res, {
      type: 'status',
      message: `Searching the web for ${ctx.snapshot.metadata.fullName} docs, adoption, and alternatives...`,
    });
    const research = await researchRepositoryWithSearch(ctx.snapshot, ctx.analysis, focusQuery, signal);
    if (!signal.aborted) {
      writeSse(res, { type: 'result', research });
    }
  } catch (err) {
    if (!signal.aborted) {
      writeSse(res, { type: 'error', error: formatGeminiError(err) });
    }
  } finally {
    res.end();
  }
});

async function startServer(): Promise<void> {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RepoLens server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
