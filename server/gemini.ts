import { GoogleGenAI } from '@google/genai';
import type {
  RepoAnalysis,
  RepoSnapshot,
  ResearchResult,
  ResearchSource,
  SimulationResult,
} from '../shared/types.ts';

const MODEL_NAME = 'gemini-helium';

let cachedClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.');
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

export function formatGeminiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (/PERMISSION_DENIED|403|API_KEY_INVALID|API key not valid/i.test(raw)) {
    return 'Gemini API authentication failed. Check or update GEMINI_API_KEY in Settings > Secrets.';
  }
  if (/RESOURCE_EXHAUSTED|429|quota/i.test(raw)) {
    return 'Gemini API rate limit or quota reached. Please wait a moment and try again, or check your key tier in Settings > Secrets.';
  }
  if (/NOT_FOUND|404/i.test(raw)) {
    return 'The configured Gemini model could not be found. Please retry shortly.';
  }
  return raw || 'An unexpected error occurred while calling Gemini.';
}

function buildRepoContext(snapshot: RepoSnapshot, maxFiles = 8, maxPerFile = 4200): string {
  const { metadata, tree, languages, keyFiles } = snapshot;
  const langEntries = Object.entries(languages)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([lang, bytes]) => `${lang} (${bytes}B)`)
    .join(', ');

  const treePreview = tree
    .slice(0, 80)
    .map((n) => `${n.type === 'tree' ? '[D]' : '   '} ${n.path}`)
    .join('\n');

  const filesText = keyFiles
    .slice(0, maxFiles)
    .map((f) => `--- ${f.path}${f.truncated ? ' (trunc)' : ''} ---\n${f.content.slice(0, maxPerFile)}`)
    .join('\n\n');

  return [
    `REPO: ${metadata.fullName}`,
    `DESC: ${metadata.description}`,
    `LANG: ${langEntries || metadata.language}`,
    `TOPICS: ${metadata.topics.join(', ') || 'none'}`,
    '',
    'TREE:',
    treePreview || '(empty)',
    '',
    'FILES:',
    filesText || '(none)',
  ].join('\n');
}

function stripHtmlFence(raw: string): string {
  let text = raw.trim();
  const fenced = text.match(/```(?:html)?\s*([\s\S]*?)\s*```/i);
  if (fenced) {
    text = fenced[1].trim();
  }
  const docIdx = text.search(/<!doctype\s+html|<html[\s>]/i);
  if (docIdx > 0) {
    text = text.slice(docIdx).trim();
  }
  return text;
}

function extractSimulationMeta(html: string, fallbackName: string): { summary: string; hints: string[] } {
  const summaryMatch = html.match(/<meta\s+name=["']repolens-summary["']\s+content=["']([^"']+)["']/i);
  const hintsMatch = html.match(/<meta\s+name=["']repolens-hints["']\s+content=["']([^"']+)["']/i);

  const summary = summaryMatch?.[1]?.trim() || `Interactive preview of ${fallbackName}`;
  const hints = hintsMatch?.[1]
    ? hintsMatch[1]
        .split('|')
        .map((h) => h.trim())
        .filter(Boolean)
        .slice(0, 4)
    : [];

  return { summary, hints };
}

function safeParseJson<T>(raw: string, fallbackMessage: string): T {
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
    if (fenced) {
      return JSON.parse(fenced[1]) as T;
    }
    const objMatch = trimmed.match(/\{[\s\S]*\}/);
    if (objMatch) {
      return JSON.parse(objMatch[0]) as T;
    }
    throw new Error(fallbackMessage);
  }
}

export async function analyzeRepository(snapshot: RepoSnapshot, signal?: AbortSignal): Promise<RepoAnalysis> {
  const ai = getAiClient();
  const context = buildRepoContext(snapshot, 8, 3500);

  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    store: false,
    system_instruction:
      'Analyze the provided GitHub repository concisely using only evidence from its tree and files. Return compact JSON strictly matching the schema.',
    input: ['Analyze this repository:', '', context].join('\n'),
    generation_config: {
      thinking_level: 'minimal',
    },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          appName: { type: 'string' },
          tagline: { type: 'string' },
          summary: { type: 'string' },
          appType: {
            type: 'string',
            enum: ['web-app', 'cli', 'library', 'api', 'game', 'desktop', 'tool'],
          },
          techStack: { type: 'array', items: { type: 'string' } },
          entryPoints: { type: 'array', items: { type: 'string' } },
          architectureNodes: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                name: { type: 'string' },
                layer: { type: 'string', enum: ['entry', 'ui', 'logic', 'data', 'infra'] },
                role: { type: 'string' },
                fileRef: { type: 'string' },
              },
              required: ['id', 'name', 'layer', 'role', 'fileRef'],
            },
          },
          coreFlows: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                order: { type: 'integer' },
                title: { type: 'string' },
                description: { type: 'string' },
                fileRef: { type: 'string' },
              },
              required: ['order', 'title', 'description', 'fileRef'],
            },
          },
          simulatedFeatures: { type: 'array', items: { type: 'string' } },
          keyInsights: { type: 'array', items: { type: 'string' } },
          refinementSuggestions: { type: 'array', items: { type: 'string' } },
        },
        required: [
          'appName',
          'tagline',
          'summary',
          'appType',
          'techStack',
          'entryPoints',
          'architectureNodes',
          'coreFlows',
          'simulatedFeatures',
          'keyInsights',
          'refinementSuggestions',
        ],
      },
    },
  }, { signal });

  const text = interaction.output_text?.trim() || '';
  if (!text) {
    throw new Error('Gemini returned an empty repository analysis. Please try again.');
  }
  return safeParseJson<RepoAnalysis>(text, 'Failed to parse repository analysis from Gemini.');
}

const SIMULATION_SYSTEM_INSTRUCTION = `Output ONLY a complete, self-contained HTML5 document starting with <!doctype html> (no markdown fences, no commentary before or after).
Inside <head>, include these two meta tags:
<meta name="repolens-summary" content="One concise sentence summarizing what is simulated.">
<meta name="repolens-hints" content="First interaction to try|Second interaction to try|Third interaction to try">

Strict speed & quality rules:
1. Keep the code crisp, clean, and fast (~180 to 320 total lines) — high polish, zero bloat or repetitive SVG paths.
2. Zero external requests: NO CDNs, Google Fonts, external JS/CSS/images, or fetch(). Use clean system fonts, tight modern CSS, tiny inline SVGs, and pure vanilla ES6 JS.
3. Sandbox safe: NEVER touch window.parent, window.top, localStorage, sessionStorage, indexedDB, cookies, alert(), confirm(), or prompt(). Keep state purely in JS memory.
4. Make every control genuinely interactive (tabs, buttons, search/filter, forms, toggles, live terminal commands, API tester, canvas drawing, or playground) with real domain-authentic sample data grounded in the repo.
5. Mirror the repository's real purpose:
   - Web app -> faithful interactive workspace/UI with working controls & state updates
   - CLI -> interactive terminal with clickable preset commands + typed command execution
   - Library/SDK -> interactive code playground with live options + simulated output panel
   - API/backend -> interactive endpoint tester with editable payload + realistic JSON response
   - Game/canvas -> playable interactive canvas right in the preview
6. Responsive light or dark aesthetic matching the repo, crisp 1px borders, subtle inline feedback toast, zero overflow, zero console errors.`;

export async function generateSimulationStream(
  snapshot: RepoSnapshot,
  onProgress: (charsGenerated: number) => void,
  signal?: AbortSignal
): Promise<SimulationResult> {
  const ai = getAiClient();
  const context = buildRepoContext(snapshot, 7, 3000);

  const stream = await ai.interactions.create({
    model: MODEL_NAME,
    store: false,
    stream: true,
    system_instruction: SIMULATION_SYSTEM_INSTRUCTION,
    input: [
      `Build a live, interactive single-file HTML simulation of "${snapshot.metadata.fullName}" so a user can immediately test its core UI and flow in the browser.`,
      '',
      context,
    ].join('\n'),
    generation_config: {
      thinking_level: 'minimal',
    },
  }, { signal });

  let rawOutput = '';
  let lastReported = 0;

  for await (const event of stream) {
    if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
      rawOutput += event.delta.text;
      if (rawOutput.length - lastReported >= 350) {
        lastReported = rawOutput.length;
        onProgress(rawOutput.length);
      }
    }
  }

  onProgress(rawOutput.length);
  const cleanedHtml = stripHtmlFence(rawOutput);
  if (!cleanedHtml || !cleanedHtml.includes('<')) {
    throw new Error('Generated simulation HTML was incomplete. Please try again.');
  }

  const meta = extractSimulationMeta(cleanedHtml, snapshot.metadata.name);
  return {
    html: cleanedHtml,
    summary: meta.summary,
    interactiveHints: meta.hints,
    generatedAt: new Date().toISOString(),
  };
}

export async function refineSimulation(
  currentHtml: string,
  instruction: string,
  snapshot: RepoSnapshot,
  analysis: RepoAnalysis,
  signal?: AbortSignal
): Promise<SimulationResult> {
  const ai = getAiClient();

  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    store: false,
    system_instruction: SIMULATION_SYSTEM_INSTRUCTION,
    input: [
      `Update this existing HTML simulation of "${analysis.appName}" (${snapshot.metadata.fullName}). Keep all existing working controls and sandbox rules.`,
      `REQUEST: ${instruction}`,
      '',
      'CURRENT HTML:',
      currentHtml,
    ].join('\n'),
    generation_config: {
      thinking_level: 'minimal',
    },
  }, { signal });

  const rawOutput = interaction.output_text?.trim() || '';
  const cleanedHtml = stripHtmlFence(rawOutput);
  if (!cleanedHtml || !cleanedHtml.includes('<')) {
    throw new Error('Updated simulation HTML was incomplete. Please try again.');
  }

  const meta = extractSimulationMeta(cleanedHtml, analysis.appName);
  return {
    html: cleanedHtml,
    summary: meta.summary,
    interactiveHints: meta.hints,
    generatedAt: new Date().toISOString(),
  };
}

export async function researchRepositoryWithSearch(
  snapshot: RepoSnapshot,
  analysis: RepoAnalysis,
  focusQuery?: string,
  signal?: AbortSignal
): Promise<ResearchResult> {
  const ai = getAiClient();
  const repoName = snapshot.metadata.fullName;
  const queryText = focusQuery?.trim()
    ? `${repoName} — ${focusQuery.trim()}`
    : `${repoName} architecture, ecosystem alternatives, real-world adoption, and known trade-offs`;

  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    store: false,
    tools: [{ type: 'google_search' }],
    generation_config: {
      thinking_level: 'minimal',
    },
    system_instruction:
      'You are a technical researcher using Google Search grounding. Produce a crisp markdown brief with sections: Overview & Adoption, Architectural Trade-offs, Ecosystem Alternatives, and Practical Recommendations. Cite real findings only.',
    input: [
      `Research "${repoName}" (${snapshot.metadata.htmlUrl}).`,
      `Description: ${snapshot.metadata.description}`,
      `Stack: ${analysis.techStack.join(', ')}`,
      focusQuery?.trim() ? `Focus: ${focusQuery.trim()}` : '',
      'Summarize docs, recent releases, real-world feedback, and similar alternatives.',
    ].filter(Boolean).join('\n'),
  }, { signal });

  let report = '';
  const sourcesMap = new Map<string, ResearchSource>();
  const searchQueries: string[] = [];

  for (const step of interaction.steps ?? []) {
    if (step.type === 'google_search_call') {
      const args = (step as { arguments?: { queries?: string[]; query?: string } }).arguments;
      if (Array.isArray(args?.queries)) {
        for (const q of args.queries) {
          if (typeof q === 'string' && q.trim()) searchQueries.push(q.trim());
        }
      } else if (typeof args?.query === 'string' && args.query.trim()) {
        searchQueries.push(args.query.trim());
      }
    }
    if (step.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block.type === 'text') {
          if (block.text) report += block.text;
          const annotations = (block as { annotations?: Array<{ type?: string; url?: string; title?: string }> }).annotations ?? [];
          for (const ann of annotations) {
            if (ann.type === 'url_citation' && ann.url && /^https?:\/\//i.test(ann.url)) {
              if (!sourcesMap.has(ann.url)) {
                sourcesMap.set(ann.url, {
                  url: ann.url,
                  title: ann.title?.trim() || ann.url,
                });
              }
            }
          }
        }
      }
    }
  }

  if (!report.trim()) {
    report = interaction.output_text?.trim() || 'No research findings returned for this repository.';
  }

  return {
    query: queryText,
    report: report.trim(),
    sources: Array.from(sourcesMap.values()),
    searchQueries: Array.from(new Set(searchQueries)),
    generatedAt: new Date().toISOString(),
  };
}
