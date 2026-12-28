import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { fetchGitHubRepository, fetchRawRepoFile, parseGitHubUrl } from './server/github.ts';
import {
  analyzeRepository,
  formatGeminiError,
  generateSimulationStream,
  refineSimulation,
  researchRepositoryWithSearch,
} from './server/gemini.ts';
import { rateLimit } from './server/rateLimit.ts';
import type {
  BuildStreamEvent,
  RepoAnalysis,
  RepoSnapshot,
  ResearchStreamEvent,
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
  // Stops the sandboxed preview from navigating itself to an external site
  res.setHeader('Content-Security-Policy', "frame-src 'self'");
  next();
});

function writeSse(res: Response, payload: BuildStreamEvent | ResearchStreamEvent): void {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

// Aborts when the client disconnects before the response has finished.
// (req 'close' fires as soon as the body is read, so it cannot be used.)
function abortOnDisconnect(res: Response): AbortController {
  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });
  return controller;
}

const aiLimit = rateLimit(15, 10 * 60_000);
const fileLimit = rateLimit(120, 10 * 60_000);
const MAX_HTML_CHARS = 120_000;

function initSse(res: Response): void {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
}

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

app.post('/api/repo/build', aiLimit, async (req: Request, res: Response) => {
  const repoUrl = typeof req.body?.repoUrl === 'string' ? req.body.repoUrl.trim() : '';
  if (!repoUrl) {
    res.status(400).json({ error: 'Please provide a GitHub repository URL.' });
    return;
  }

  initSse(res);
  const controller = abortOnDisconnect(res);
  const { signal } = controller;

  try {
    // Validate early before making network calls
    const parsed = parseGitHubUrl(repoUrl);
    if (!signal.aborted) {
      writeSse(res, {
        type: 'status',
        stage: 'fetching',
        message: `Fetching structure and key files from ${parsed.owner}/${parsed.repo}...`,
      });
    }

    const snapshot = await fetchGitHubRepository(repoUrl);
    if (signal.aborted) {
      res.end();
      return;
    }
    writeSse(res, { type: 'snapshot', snapshot });

    writeSse(res, {
      type: 'status',
      stage: 'generating',
      message: `Analyzing ${snapshot.keyFiles.length} key files and streaming live preview in parallel...`,
    });

    const [analysis, simulation] = await Promise.all([
      analyzeRepository(snapshot, signal).then((result) => {
        if (!signal.aborted) {
          writeSse(res, { type: 'analysis', analysis: result });
        }
        return result;
      }),
      generateSimulationStream(snapshot, (charsGenerated) => {
        if (!signal.aborted) {
          writeSse(res, { type: 'progress', stage: 'generating', charsGenerated });
        }
      }, signal).then((result) => {
        if (!signal.aborted) {
          writeSse(res, { type: 'simulation', simulation: result });
        }
        return result;
      }),
    ]);

    if (signal.aborted) {
      res.end();
      return;
    }
    void analysis;
    void simulation;
    writeSse(res, { type: 'complete' });
  } catch (err) {
    if (!signal.aborted) {
      writeSse(res, {
        type: 'error',
        error: formatGeminiError(err),
      });
    }
    // If one Gemini call failed, stop the other one
    controller.abort();
  } finally {
    res.end();
  }
});

app.get('/api/repo/file', fileLimit, async (req: Request, res: Response) => {
  const owner = typeof req.query.owner === 'string' ? req.query.owner.trim() : '';
  const repo = typeof req.query.repo === 'string' ? req.query.repo.trim() : '';
  const branch = typeof req.query.branch === 'string' ? req.query.branch.trim() : 'main';
  const filePath = typeof req.query.path === 'string' ? req.query.path.trim() : '';

  if (!owner || !repo || !filePath) {
    res.status(400).json({ error: 'Missing required file parameters (owner, repo, path).' });
    return;
  }

  try {
    const file = await fetchRawRepoFile(owner, repo, branch, filePath, 24_000);
    res.json(file);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to fetch file.';
    res.status(502).json({ error: message });
  }
});

app.post('/api/repo/refine', aiLimit, async (req: Request, res: Response) => {
  const currentHtml = typeof req.body?.currentHtml === 'string' ? req.body.currentHtml : '';
  const instruction = typeof req.body?.instruction === 'string' ? req.body.instruction.trim() : '';
  const snapshot = req.body?.snapshot as RepoSnapshot | undefined;
  const analysis = req.body?.analysis as RepoAnalysis | undefined;

  if (!currentHtml || !instruction || !snapshot?.metadata?.fullName || !analysis?.appName) {
    res.status(400).json({ error: 'Missing simulation content, instruction, or repository context.' });
    return;
  }

  if (currentHtml.length > MAX_HTML_CHARS) {
    res.status(413).json({ error: 'This simulation is too large to refine. Rebuild it and try again.' });
    return;
  }

  const { signal } = abortOnDisconnect(res);
  try {
    const updated = await refineSimulation(currentHtml, instruction.slice(0, 1200), snapshot, analysis, signal);
    if (!signal.aborted && !res.headersSent) res.json(updated);
  } catch (err) {
    if (!signal.aborted && !res.headersSent) res.status(502).json({ error: formatGeminiError(err) });
  }
});

app.post('/api/repo/research', aiLimit, async (req: Request, res: Response) => {
  const snapshot = req.body?.snapshot as RepoSnapshot | undefined;
  const analysis = req.body?.analysis as RepoAnalysis | undefined;
  const focusQuery = typeof req.body?.focusQuery === 'string' ? req.body.focusQuery.trim() : undefined;

  if (!snapshot?.metadata?.fullName || !analysis?.appName) {
    res.status(400).json({ error: 'Analyze a repository before running web research.' });
    return;
  }

  initSse(res);
  const controller = abortOnDisconnect(res);
  const { signal } = controller;

  try {
    writeSse(res, {
      type: 'status',
      message: `Searching the web for ${snapshot.metadata.fullName} docs, adoption, and alternatives...`,
    });
    const research = await researchRepositoryWithSearch(snapshot, analysis, focusQuery, signal);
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
