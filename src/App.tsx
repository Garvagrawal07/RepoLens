import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  FolderGit2,
  GitFork,
  Globe,
  Layers,
  Loader2,
  Play,
  Star,
  Trash2,
} from 'lucide-react';
import type {
  BuildStreamEvent,
  HistoryEntry,
  RepoAnalysis,
  RepoSnapshot,
  ResearchResult,
  ResearchStreamEvent,
  SimulationResult,
} from '../shared/types.ts';
import { loadHistory, removeHistoryEntry, saveHistoryEntry } from './lib/storage.ts';
import { readPostSse } from './lib/sse.ts';
import { PreviewPane } from './components/PreviewPane.tsx';
import { ArchitectureView } from './components/ArchitectureView.tsx';
import { FileExplorer } from './components/FileExplorer.tsx';
import { ResearchPanel } from './components/ResearchPanel.tsx';

type ViewMode = 'home' | 'workspace' | 'history';
type WorkspaceTab = 'preview' | 'architecture' | 'files' | 'research';
type BuildStage = 'fetching' | 'analyzing' | 'generating' | null;

const EXAMPLE_REPOS = [
  {
    fullName: 'excalidraw/excalidraw',
    url: 'https://github.com/excalidraw/excalidraw',
    label: 'Virtual hand-drawn whiteboard app',
  },
  {
    fullName: 'vercel/swr',
    url: 'https://github.com/vercel/swr',
    label: 'React Hooks for data fetching',
  },
  {
    fullName: 'chalk/chalk',
    url: 'https://github.com/chalk/chalk',
    label: 'Terminal string styling library',
  },
  {
    fullName: 'pmndrs/zustand',
    url: 'https://github.com/pmndrs/zustand',
    label: 'Minimal React state management',
  },
];

function formatCompactNumber(n: number): string {
  if (n >= 1000) {
    return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k`;
  }
  return String(n);
}

export default function App() {
  const [view, setView] = useState<ViewMode>('home');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('preview');
  const [repoInput, setRepoInput] = useState('');
  const [history, setHistory] = useState<HistoryEntry[]>(() => loadHistory());

  const [building, setBuilding] = useState(false);
  const [buildStage, setBuildStage] = useState<BuildStage>(null);
  const [buildMessage, setBuildMessage] = useState('');
  const [buildError, setBuildError] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [streamedChars, setStreamedChars] = useState(0);

  const [snapshot, setSnapshot] = useState<RepoSnapshot | null>(null);
  const [analysis, setAnalysis] = useState<RepoAnalysis | null>(null);
  const [simulation, setSimulation] = useState<SimulationResult | null>(null);
  const [research, setResearch] = useState<ResearchResult | null>(null);

  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [refining, setRefining] = useState(false);
  const [refineError, setRefineError] = useState<string | null>(null);

  const [researchLoading, setResearchLoading] = useState(false);
  const [researchStatus, setResearchStatus] = useState<string | null>(null);
  const [researchError, setResearchError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  // Bumped whenever another repository is shown, so late results are dropped
  const sessionRef = useRef(0);
  const researchAbortRef = useRef<AbortController | null>(null);
  const refineAbortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!building) return;
    const startedAt = Date.now();
    setElapsedSec(0);
    const id = window.setInterval(() => {
      setElapsedSec((Date.now() - startedAt) / 1000);
    }, 200);
    return () => window.clearInterval(id);
  }, [building]);

  const startSession = useCallback(() => {
    sessionRef.current += 1;
    refineAbortRef.current?.abort();
    researchAbortRef.current?.abort();
    setRefining(false);
    setResearchLoading(false);
    setResearchStatus(null);
  }, []);

  const persistCurrent = useCallback(
    (
      nextSnapshot: RepoSnapshot,
      nextAnalysis: RepoAnalysis,
      nextSimulation: SimulationResult,
      nextResearch?: ResearchResult | null
    ) => {
      const entry: HistoryEntry = {
        id: nextSnapshot.metadata.fullName.toLowerCase(),
        fullName: nextSnapshot.metadata.fullName,
        repoUrl: nextSnapshot.metadata.htmlUrl,
        appName: nextAnalysis.appName,
        tagline: nextAnalysis.tagline,
        language: nextSnapshot.metadata.language,
        stars: nextSnapshot.metadata.stars,
        savedAt: new Date().toISOString(),
        snapshot: nextSnapshot,
        analysis: nextAnalysis,
        simulation: nextSimulation,
        research: nextResearch ?? null,
      };
      setHistory(saveHistoryEntry(entry));
    },
    []
  );

  const runBuild = useCallback(
    async (rawUrl: string) => {
      const url = rawUrl.trim();
      if (!url) {
        setBuildError('Paste a public GitHub repository URL to begin.');
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      startSession();

      setRepoInput(url);
      setView('workspace');
      setActiveTab('preview');
      setBuilding(true);
      setBuildStage('fetching');
      setBuildMessage('Connecting to GitHub and inspecting repository structure...');
      setBuildError(null);
      setRefineError(null);
      setResearchError(null);
      setStreamedChars(0);

      setSnapshot(null);
      setAnalysis(null);
      setSimulation(null);
      setResearch(null);
      setSelectedFilePath(null);

      let latestSnapshot: RepoSnapshot | null = null;
      let latestAnalysis: RepoAnalysis | null = null;
      let latestSimulation: SimulationResult | null = null;

      try {
        await readPostSse<BuildStreamEvent>(
          '/api/repo/build',
          { repoUrl: url },
          (event) => {
            if (event.type === 'status') {
              if (event.stage) setBuildStage(event.stage);
              if (event.message) setBuildMessage(event.message);
            } else if (event.type === 'progress' && typeof event.charsGenerated === 'number') {
              setStreamedChars(event.charsGenerated);
            } else if (event.type === 'snapshot' && event.snapshot) {
              latestSnapshot = event.snapshot;
              setSnapshot(event.snapshot);
              setSelectedFilePath(event.snapshot.keyFiles[0]?.path || null);
            } else if (event.type === 'analysis' && event.analysis) {
              latestAnalysis = event.analysis;
              setAnalysis(event.analysis);
            } else if (event.type === 'simulation' && event.simulation) {
              latestSimulation = event.simulation;
              setSimulation(event.simulation);
            } else if (event.type === 'error') {
              throw new Error(event.error || 'Failed to build repository simulation.');
            }
          },
          controller.signal
        );

        if (latestSnapshot && latestAnalysis && latestSimulation) {
          persistCurrent(latestSnapshot, latestAnalysis, latestSimulation, null);
        }
        setBuildStage(null);
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        setBuildError(err instanceof Error ? err.message : 'Something went wrong while analyzing the repository.');
      } finally {
        // A newer build owns the loading state
        if (abortRef.current === controller) setBuilding(false);
      }
    },
    [persistCurrent, startSession]
  );

  const handleRefine = useCallback(
    async (instruction: string) => {
      if (!snapshot || !analysis || !simulation || refining) return;
      setRefining(true);
      setRefineError(null);
      const session = sessionRef.current;
      const controller = new AbortController();
      refineAbortRef.current = controller;

      try {
        const res = await fetch('/api/repo/refine', {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            currentHtml: simulation.html,
            instruction,
            snapshot,
            analysis,
          }),
        });
        const data = (await res.json()) as SimulationResult & { error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Unable to update simulation.');
        }
        if (session !== sessionRef.current) return;
        setSimulation(data);
        persistCurrent(snapshot, analysis, data, research);
      } catch (err) {
        if (session !== sessionRef.current) return;
        setRefineError(err instanceof Error ? err.message : 'Failed to refine simulation.');
      } finally {
        if (session === sessionRef.current) setRefining(false);
      }
    },
    [snapshot, analysis, simulation, research, refining, persistCurrent]
  );

  const handleRunResearch = useCallback(
    async (focusQuery?: string) => {
      if (!snapshot || !analysis || researchLoading) return;
      setResearchLoading(true);
      setResearchError(null);
      const session = sessionRef.current;
      const controller = new AbortController();
      researchAbortRef.current = controller;
      setResearchStatus('Searching the web for repository documentation, feedback, and alternatives...');

      try {
        await readPostSse<ResearchStreamEvent>(
          '/api/repo/research',
          { snapshot, analysis, focusQuery },
          (event) => {
            if (session !== sessionRef.current) return;
            if (event.type === 'status' && event.message) {
              setResearchStatus(event.message);
            } else if (event.type === 'result' && event.research) {
              setResearch(event.research);
              if (simulation) {
                persistCurrent(snapshot, analysis, simulation, event.research);
              }
            } else if (event.type === 'error') {
              throw new Error(event.error || 'Web research failed.');
            }
          },
          controller.signal
        );
      } catch (err) {
        if (session !== sessionRef.current) return;
        setResearchError(err instanceof Error ? err.message : 'Unable to complete web research.');
      } finally {
        if (session === sessionRef.current) {
          setResearchLoading(false);
          setResearchStatus(null);
        }
      }
    },
    [snapshot, analysis, simulation, researchLoading, persistCurrent]
  );

  const handleOpenHistory = (entry: HistoryEntry) => {
    abortRef.current?.abort();
    startSession();
    setBuilding(false);
    setBuildError(null);
    setBuildStage(null);
    setRefineError(null);
    setResearchError(null);
    setRepoInput(entry.repoUrl);
    setSnapshot(entry.snapshot);
    setAnalysis(entry.analysis);
    setSimulation(entry.simulation);
    setResearch(entry.research ?? null);
    setSelectedFilePath(entry.snapshot.keyFiles[0]?.path || null);
    setActiveTab('preview');
    setView('workspace');
  };

  const handleOpenFile = (path: string) => {
    setSelectedFilePath(path);
    setActiveTab('files');
  };

  const handleResetHome = () => {
    abortRef.current?.abort();
    setBuilding(false);
    setBuildError(null);
    setView('home');
    setTimeout(() => inputRef.current?.focus(), 60);
  };

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    runBuild(repoInput);
  };

  const stageList: Array<{ key: Exclude<BuildStage, null>; label: string; done: boolean }> = [
    { key: 'fetching', label: 'Fetch repository files', done: Boolean(snapshot) },
    { key: 'analyzing', label: 'Analyze architecture', done: Boolean(analysis) },
    { key: 'generating', label: 'Build interactive preview', done: Boolean(simulation) },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#f6f7f9] text-slate-900">
      {/* Top Bar Contract: Brand wordmark — concise nav links — 1 primary action */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200">
        <div className="max-w-[1440px] mx-auto px-5 md:px-8 min-h-16 py-2 flex flex-wrap items-center justify-between gap-x-8 gap-y-2">
          <button
            type="button"
            onClick={() => setView('home')}
            className="font-display text-[18px] font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            RepoLens
          </button>

          <nav className="order-last w-full justify-center sm:order-none sm:w-auto flex items-center gap-7 text-[14px] font-medium">
            <button
              type="button"
              onClick={() => setView('home')}
              className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'home' ? 'text-slate-900 underline underline-offset-8 decoration-2 decoration-blue-700' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Explore
            </button>
            {snapshot && (
              <button
                type="button"
                onClick={() => setView('workspace')}
                className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  view === 'workspace' ? 'text-slate-900 underline underline-offset-8 decoration-2 decoration-blue-700' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Workspace
              </button>
            )}
            <button
              type="button"
              onClick={() => setView('history')}
              className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'history' ? 'text-slate-900 underline underline-offset-8 decoration-2 decoration-blue-700' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              History
            </button>
          </nav>

          <button
            type="button"
            onClick={handleResetHome}
            className="px-4 py-2 text-[13px] font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            New Repository
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1440px] mx-auto px-5 md:px-8 py-8 md:py-10">
        {/* HOME / LANDING VIEW */}
        {view === 'home' && (
          <div className="max-w-4xl mx-auto pt-6 md:pt-14 pb-12">
            <h1 className="text-[clamp(2.25rem,4.5vw,3.5rem)] font-bold tracking-[-0.03em] leading-[1.08] text-slate-900 [text-wrap:balance]">
              Run any GitHub repo as a live interactive preview.
            </h1>
            <p className="mt-5 text-[16.5px] leading-[1.6] text-slate-600 max-w-[60ch]">
              Paste a public repository URL. RepoLens reads its file structure and key source files, maps how the architecture fits together, and builds a clickable simulation you can test right in the browser.
            </p>

            {/* Primary URL input */}
            <form onSubmit={handleSubmitForm} className="mt-9">
              <div className="flex flex-col sm:flex-row gap-2.5 p-2 bg-white border border-slate-200 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                <div className="flex items-center gap-2.5 flex-1 px-3 py-1.5 min-w-0">
                  <FolderGit2 className="w-5 h-5 text-slate-400 shrink-0" />
                  <input
                    ref={inputRef}
                    type="text"
                    value={repoInput}
                    onChange={(e) => {
                      setRepoInput(e.target.value);
                      if (buildError) setBuildError(null);
                    }}
                    placeholder="https://github.com/owner/repository"
                    aria-label="GitHub repository URL"
                    className="w-full text-[15px] text-slate-900 placeholder:text-slate-400 bg-transparent focus:outline-none font-mono"
                  />
                </div>
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 text-[14px] font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Simulate Repo
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
              {buildError && (
                <p className="mt-3 text-[13.5px] text-red-700">{buildError}</p>
              )}
            </form>

            {/* Quick-try public repositories */}
            <div className="mt-10 pt-8 border-t border-slate-200">
              <h2 className="text-[13px] font-semibold text-slate-900">Try a public repository</h2>
              <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                {EXAMPLE_REPOS.map((item) => (
                  <button
                    key={item.fullName}
                    type="button"
                    onClick={() => runBuild(item.url)}
                    className="group text-left p-4 rounded-xl border border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-mono text-[13.5px] font-medium text-slate-900 group-hover:text-blue-700 transition-colors truncate">
                        {item.fullName}
                      </span>
                      <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-blue-700 group-hover:translate-x-0.5 transition-all shrink-0" />
                    </div>
                    <p className="mt-1 text-[13px] text-slate-600">{item.label}</p>
                  </button>
                ))}
              </div>
            </div>

            {/* Recent history preview if present */}
            {history.length > 0 && (
              <div className="mt-10 pt-8 border-t border-slate-200">
                <div className="flex items-center justify-between">
                  <h2 className="text-[13px] font-semibold text-slate-900">Recent simulations</h2>
                  <button
                    type="button"
                    onClick={() => setView('history')}
                    className="text-[13px] font-medium text-blue-700 hover:underline cursor-pointer"
                  >
                    View all
                  </button>
                </div>
                <div className="mt-4 divide-y divide-slate-200 border border-slate-200 rounded-xl bg-white overflow-hidden">
                  {history.slice(0, 3).map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => handleOpenHistory(entry)}
                      className="w-full px-5 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-[14px] font-medium text-slate-900 truncate">
                          {entry.appName}
                        </div>
                        <div className="mt-0.5 text-[12.5px] text-slate-500 flex items-center gap-2 truncate">
                          <span className="font-mono">{entry.fullName}</span>
                          <span aria-hidden="true">·</span>
                          <span>{entry.language}</span>
                        </div>
                      </div>
                      <span className="text-[12.5px] text-slate-500 whitespace-nowrap shrink-0">
                        Open preview
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* HISTORY VIEW */}
        {view === 'history' && (
          <div className="max-w-5xl mx-auto">
            <div className="flex items-end justify-between gap-4 pb-6 border-b border-slate-200">
              <div>
                <h1 className="text-[28px] font-bold tracking-tight text-slate-900">
                  Saved simulations
                </h1>
                <p className="mt-1 text-[14.5px] text-slate-600">
                  Reopen previously analyzed GitHub repositories stored locally in this browser.
                </p>
              </div>
            </div>

            {history.length === 0 ? (
              <div className="mt-8 border border-slate-200 rounded-xl bg-white p-10 text-center">
                <p className="text-[15px] font-medium text-slate-900">No simulations saved yet</p>
                <p className="mt-1.5 text-[14px] text-slate-600">
                  Analyze a public GitHub repository to save its interactive preview here.
                </p>
                <button
                  type="button"
                  onClick={handleResetHome}
                  className="mt-5 px-4 py-2 text-[13.5px] font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors cursor-pointer"
                >
                  Simulate a repository
                </button>
              </div>
            ) : (
              <div className="mt-6 border border-slate-200 rounded-xl bg-white divide-y divide-slate-200 overflow-hidden">
                {history.map((entry) => (
                  <div
                    key={entry.id}
                    className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => handleOpenHistory(entry)}
                      className="text-left min-w-0 flex-1 cursor-pointer"
                    >
                      <div className="text-[15px] font-semibold text-slate-900 truncate">
                        {entry.appName}
                      </div>
                      <p className="mt-0.5 text-[13.5px] text-slate-600 truncate">
                        {entry.tagline}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[12px] text-slate-500">
                        <span className="font-mono">{entry.fullName}</span>
                        <span aria-hidden="true">·</span>
                        <span>{entry.language}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{formatCompactNumber(entry.stars)} stars</span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {new Date(entry.savedAt).toLocaleDateString()}
                        </span>
                      </div>
                    </button>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleOpenHistory(entry)}
                        className="px-3.5 py-1.5 text-[13px] font-medium text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        Open
                      </button>
                      <button
                        type="button"
                        onClick={() => setHistory(removeHistoryEntry(entry.id))}
                        aria-label={`Remove ${entry.fullName} from history`}
                        className="p-2 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ACTIVE WORKSPACE VIEW */}
        {view === 'workspace' && (
          <div className="space-y-6">
            {/* Compact repository header */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-slate-200">
              <div className="min-w-0">
                <div className="flex items-center gap-3 flex-wrap">
                  <h1 className="text-[22px] md:text-[26px] font-bold tracking-tight text-slate-900 truncate">
                    {analysis?.appName || snapshot?.metadata.name || 'Loading repository...'}
                  </h1>
                  {snapshot && (
                    <a
                      href={snapshot.metadata.htmlUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-[13px] text-slate-500 hover:text-blue-700 transition-colors"
                    >
                      <span>{snapshot.metadata.fullName}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>

                {snapshot && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-slate-600">
                    <span>{snapshot.metadata.language}</span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Star className="w-3.5 h-3.5 text-slate-400" />
                      {formatCompactNumber(snapshot.metadata.stars)}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <GitFork className="w-3.5 h-3.5 text-slate-400" />
                      {formatCompactNumber(snapshot.metadata.forks)}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="font-mono text-[12px] text-slate-500">
                      {snapshot.metadata.defaultBranch}
                    </span>
                    {snapshot.metadata.license && (
                      <>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span>{snapshot.metadata.license}</span>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Quick URL switcher */}
              <form onSubmit={handleSubmitForm} className="flex items-center gap-2 w-full lg:w-auto">
                <input
                  type="text"
                  value={repoInput}
                  onChange={(e) => setRepoInput(e.target.value)}
                  placeholder="https://github.com/owner/repo"
                  aria-label="Switch GitHub repository URL"
                  className="flex-1 lg:w-80 px-3 py-2 text-[13px] font-mono rounded-lg border border-slate-200 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
                />
                <button
                  type="submit"
                  disabled={building}
                  className="px-4 py-2 text-[13px] font-medium text-slate-900 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {building ? 'Loading...' : 'Analyze'}
                </button>
              </form>
            </div>

            {/* Build Error */}
            {buildError && (
              <div className="border border-red-200 bg-red-50 rounded-xl px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-[14px] text-red-800">{buildError}</p>
                <button
                  type="button"
                  onClick={() => runBuild(repoInput)}
                  className="px-3.5 py-1.5 text-[13px] font-medium text-red-900 bg-white border border-red-200 rounded-lg hover:bg-red-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Retry
                </button>
              </div>
            )}

            {/* Live progressive build status */}
            {building && (
              <section className="border border-slate-200 rounded-xl bg-white p-6 md:p-8 space-y-6">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-3.5">
                    <Loader2 className="w-5 h-5 text-blue-700 animate-spin mt-0.5 shrink-0" />
                    <div>
                      <h2 className="text-[16px] font-semibold text-slate-900">
                        {buildMessage || 'Preparing simulation...'}
                      </h2>
                      <p className="mt-1 text-[13px] text-slate-600 tabular-nums">
                        Elapsed {elapsedSec.toFixed(1)}s
                        {streamedChars > 0
                          ? ` · ${(streamedChars / 1024).toFixed(1)} KB generated`
                          : ''}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      abortRef.current?.abort();
                      setBuilding(false);
                      setBuildStage(null);
                    }}
                    className="px-3 py-1.5 text-[12.5px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 border-t border-slate-200">
                  {stageList.map((stage, idx) => {
                    const active =
                      !stage.done &&
                      (stage.key === 'fetching'
                        ? buildStage === 'fetching'
                        : Boolean(snapshot));
                    return (
                      <div key={stage.key} className="flex items-center gap-2.5 text-[13.5px]">
                        {stage.done ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                        ) : active ? (
                          <Loader2 className="w-4 h-4 text-blue-700 animate-spin shrink-0" />
                        ) : (
                          <span className="font-mono text-[12px] text-slate-400 w-4 text-center shrink-0 tabular-nums">
                            {idx + 1}
                          </span>
                        )}
                        <span className={stage.done ? 'text-slate-900 font-medium' : active ? 'text-blue-800 font-medium' : 'text-slate-500'}>
                          {stage.label}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {analysis && (
                  <div className="pt-4 border-t border-slate-200">
                    <p className="text-[13px] font-medium text-slate-900">{analysis.appName} — {analysis.tagline}</p>
                    <p className="mt-1.5 text-[13.5px] text-slate-600 max-w-[72ch]">{analysis.summary}</p>
                  </div>
                )}
              </section>
            )}

            {/* Segmented mode tabs once data exists */}
            {(snapshot || analysis || simulation) && (
              <>
                <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit max-w-full overflow-x-auto">
                  <button
                    type="button"
                    onClick={() => setActiveTab('preview')}
                    disabled={!simulation}
                    className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-[13px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      activeTab === 'preview'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Play className="w-3.5 h-3.5" />
                    Live Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('architecture')}
                    disabled={!analysis}
                    className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-[13px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      activeTab === 'architecture'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5" />
                    Architecture
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('files')}
                    disabled={!snapshot}
                    className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-[13px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      activeTab === 'files'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <FolderGit2 className="w-3.5 h-3.5" />
                    Files
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('research')}
                    disabled={!analysis}
                    className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-[13px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      activeTab === 'research'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Globe className="w-3.5 h-3.5" />
                    Web Research
                  </button>
                </div>

                {activeTab === 'preview' && snapshot && simulation && (
                  <PreviewPane
                    snapshot={snapshot}
                    analysis={analysis || {
                      appName: snapshot.metadata.name,
                      tagline: snapshot.metadata.description,
                      summary: snapshot.metadata.description,
                      appType: 'web-app',
                      techStack: [snapshot.metadata.language],
                      entryPoints: [],
                      architectureNodes: [],
                      coreFlows: [],
                      simulatedFeatures: [],
                      keyInsights: [],
                      refinementSuggestions: [],
                    }}
                    simulation={simulation}
                    refining={refining}
                    refineError={refineError}
                    onRefine={handleRefine}
                    onOpenFile={handleOpenFile}
                  />
                )}

                {activeTab === 'architecture' && snapshot && analysis && (
                  <ArchitectureView
                    snapshot={snapshot}
                    analysis={analysis}
                    onOpenFile={handleOpenFile}
                  />
                )}

                {activeTab === 'files' && snapshot && (
                  <FileExplorer
                    snapshot={snapshot}
                    selectedPath={selectedFilePath}
                    onSelectPath={setSelectedFilePath}
                  />
                )}

                {activeTab === 'research' && snapshot && analysis && (
                  <ResearchPanel
                    snapshot={snapshot}
                    analysis={analysis}
                    research={research}
                    loading={researchLoading}
                    statusMessage={researchStatus}
                    error={researchError}
                    onRunResearch={handleRunResearch}
                  />
                )}
              </>
            )}
          </div>
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white mt-auto">
        <div className="max-w-[1440px] mx-auto px-5 md:px-8 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-[12.5px] text-slate-500">
          <span>RepoLens · Interactive previews run in an isolated browser sandbox</span>
          <span>Public GitHub repositories only</span>
        </div>
      </footer>
    </div>
  );
}
