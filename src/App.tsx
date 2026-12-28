import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ExternalLink,
  FolderGit2,
  GitFork,
  Globe,
  Layers,
  MessageSquareText,
  Play,
  RotateCw,
  Star,
} from 'lucide-react';
import type {
  HistoryEntry,
  RepoAnalysis,
  RepoSnapshot,
  ResearchResult,
  SimulationMode,
  SimulationResult,
  SimulationVersion,
} from '../shared/types.ts';
import { loadHistory, removeHistoryEntry, saveHistoryEntry } from './lib/storage.ts';
import { useRepoBuild } from './hooks/useRepoBuild.ts';
import { useSimulationVersions } from './hooks/useSimulationVersions.ts';
import { useRepoResearch } from './hooks/useRepoResearch.ts';
import { HomeView } from './components/HomeView.tsx';
import { HistoryView } from './components/HistoryView.tsx';
import { BuildProgressCard } from './components/BuildProgressCard.tsx';
import { PreviewPane } from './components/PreviewPane.tsx';
import { ArchitectureView } from './components/ArchitectureView.tsx';
import { FileExplorer } from './components/FileExplorer.tsx';
import { ResearchPanel } from './components/ResearchPanel.tsx';
import { AskRepoPanel } from './components/AskRepoPanel.tsx';

type ViewMode = 'home' | 'workspace' | 'history';
type WorkspaceTab = 'preview' | 'architecture' | 'files' | 'ask' | 'research';

function formatCompactNumber(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k`;
  return String(n);
}

export default function App() {
  const [view, setView] = useState<ViewMode>('home');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('preview');
  const [repoInput, setRepoInput] = useState('');
  const [mode, setMode] = useState<SimulationMode>('fast');
  const [history, setHistory] = useState<HistoryEntry[]>([]);

  const [snapshot, setSnapshot] = useState<RepoSnapshot | null>(null);
  const [analysis, setAnalysis] = useState<RepoAnalysis | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);

  const sessionRef = useRef(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const versionsState = useSimulationVersions(sessionRef);
  const researchState = useRepoResearch(sessionRef);

  useEffect(() => {
    let mounted = true;
    loadHistory().then((items) => {
      if (mounted) setHistory(items);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const persistCurrent = useCallback(
    async (
      nextSnapshot: RepoSnapshot,
      nextAnalysis: RepoAnalysis,
      nextSimulation: SimulationResult,
      nextVersions: SimulationVersion[] | undefined,
      nextResearch: ResearchResult | null | undefined,
      nextSessionId: string | null,
      nextMode: SimulationMode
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
        versions: nextVersions,
        research: nextResearch ?? null,
        sessionId: nextSessionId,
        mode: nextMode,
      };
      const updated = await saveHistoryEntry(entry);
      setHistory(updated);
    },
    []
  );

  const startSession = useCallback(() => {
    sessionRef.current += 1;
    versionsState.abortRefine();
    researchState.abortResearch();
  }, [versionsState.abortRefine, researchState.abortResearch]);

  const buildState = useRepoBuild({
    onStartSession: startSession,
    onResetState: useCallback(() => {
      setSnapshot(null);
      setAnalysis(null);
      setSessionId(null);
      setSelectedFilePath(null);
      versionsState.resetVersions();
      researchState.resetResearch();
    }, [versionsState.resetVersions, researchState.resetResearch]),
    onSnapshotReady: useCallback((snap: RepoSnapshot, sid: string | null) => {
      setSnapshot(snap);
      if (sid) setSessionId(sid);
      setSelectedFilePath(snap.keyFiles[0]?.path || null);
    }, []),
    onAnalysisReady: useCallback((nextAnalysis: RepoAnalysis, sid: string | null) => {
      setAnalysis(nextAnalysis);
      if (sid) setSessionId(sid);
      // Show architecture right away while simulation generates (1.2)
      setActiveTab('architecture');
    }, []),
    onSimulationReady: useCallback((sim: SimulationResult) => {
      versionsState.seedInitialVersion(sim, 'Initial build');
      setActiveTab('preview');
    }, [versionsState.seedInitialVersion]),
    onBuildComplete: useCallback(
      (
        nextSnapshot: RepoSnapshot,
        nextAnalysis: RepoAnalysis,
        nextSim: SimulationResult,
        nextSessionId: string | null,
        nextMode: SimulationMode
      ) => {
        const seeded = [
          {
            id: `${Date.now()}-init`,
            label: 'Initial build',
            html: nextSim.html,
            summary: nextSim.summary,
            interactiveHints: nextSim.interactiveHints,
            generatedAt: nextSim.generatedAt,
            mode: nextSim.mode,
            repaired: nextSim.repaired,
            verification: nextSim.verification,
          },
        ];
        void persistCurrent(nextSnapshot, nextAnalysis, nextSim, seeded, null, nextSessionId, nextMode);
      },
      [persistCurrent]
    ),
  });

  const handleRunBuild = useCallback(
    async (rawUrl: string) => {
      setRepoInput(rawUrl);
      setView('workspace');
      setActiveTab('preview');
      await buildState.runBuild(rawUrl, mode);
    },
    [buildState.runBuild, mode]
  );

  const handleRefine = useCallback(
    async (instruction: string): Promise<boolean> => {
      if (!snapshot || !analysis) return false;
      return versionsState.refine(
        instruction,
        snapshot,
        analysis,
        sessionId,
        mode,
        (nextSim, nextVersions) => {
          void persistCurrent(
            snapshot,
            analysis,
            nextSim,
            nextVersions,
            researchState.research,
            sessionId,
            mode
          );
        }
      );
    },
    [snapshot, analysis, sessionId, mode, versionsState.refine, researchState.research, persistCurrent]
  );

  const handleRunResearch = useCallback(
    async (focusQuery?: string) => {
      if (!snapshot || !analysis) return;
      await researchState.runResearch(snapshot, analysis, sessionId, focusQuery, (nextResearch) => {
        if (versionsState.simulation) {
          void persistCurrent(
            snapshot,
            analysis,
            versionsState.simulation,
            versionsState.versions,
            nextResearch,
            sessionId,
            mode
          );
        }
      });
    },
    [snapshot, analysis, sessionId, mode, researchState.runResearch, versionsState.simulation, versionsState.versions, persistCurrent]
  );

  const handleOpenHistory = (entry: HistoryEntry) => {
    buildState.cancelBuild();
    buildState.clearErrors();
    startSession();
    setRepoInput(entry.repoUrl);
    if (entry.mode) setMode(entry.mode);
    setSnapshot(entry.snapshot);
    setAnalysis(entry.analysis);
    setSessionId(entry.sessionId ?? null);
    versionsState.loadVersions(entry.versions, entry.simulation);
    researchState.setResearch(entry.research ?? null);
    researchState.setResearchError(null);
    setSelectedFilePath(entry.snapshot.keyFiles[0]?.path || null);
    setActiveTab('preview');
    setView('workspace');
  };

  const handleRemoveHistory = async (id: string) => {
    setHistory(await removeHistoryEntry(id));
  };

  const handleOpenFile = (path: string) => {
    setSelectedFilePath(path);
    setActiveTab('files');
  };

  const handleResetHome = () => {
    buildState.cancelBuild();
    buildState.clearErrors();
    setView('home');
    setTimeout(() => inputRef.current?.focus(), 60);
  };

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    void handleRunBuild(repoInput);
  };

  const lowRateLimit =
    snapshot?.rateLimit?.remaining !== null &&
    snapshot?.rateLimit?.remaining !== undefined &&
    snapshot.rateLimit.remaining <= 10;

  return (
    <div className="min-h-screen flex flex-col bg-[#f6f7f9] text-slate-900">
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
                view === 'home'
                  ? 'text-slate-900 underline underline-offset-8 decoration-2 decoration-blue-700'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Explore
            </button>
            {snapshot && (
              <button
                type="button"
                onClick={() => setView('workspace')}
                className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  view === 'workspace'
                    ? 'text-slate-900 underline underline-offset-8 decoration-2 decoration-blue-700'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Workspace
              </button>
            )}
            <button
              type="button"
              onClick={() => setView('history')}
              className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'history'
                  ? 'text-slate-900 underline underline-offset-8 decoration-2 decoration-blue-700'
                  : 'text-slate-600 hover:text-slate-900'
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
        {view === 'home' && (
          <HomeView
            repoInput={repoInput}
            mode={mode}
            buildError={buildState.buildError}
            history={history}
            inputRef={inputRef}
            onRepoInputChange={(v) => {
              setRepoInput(v);
              if (buildState.buildError) buildState.clearErrors();
            }}
            onModeChange={setMode}
            onSubmit={handleSubmitForm}
            onSelectExample={(url) => void handleRunBuild(url)}
            onOpenHistoryEntry={handleOpenHistory}
            onOpenHistoryView={() => setView('history')}
          />
        )}

        {view === 'history' && (
          <HistoryView
            history={history}
            onOpenEntry={handleOpenHistory}
            onRemoveEntry={(id) => void handleRemoveHistory(id)}
            onStartNew={handleResetHome}
          />
        )}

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
                    {snapshot.commitSha && (
                      <>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="font-mono text-[12px] text-slate-500">
                          {snapshot.commitSha.slice(0, 7)}
                        </span>
                      </>
                    )}
                    {lowRateLimit && snapshot.rateLimit?.resetAt && (
                      <>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="text-amber-700 tabular-nums">
                          GitHub API: {snapshot.rateLimit.remaining} left (resets{' '}
                          {new Date(snapshot.rateLimit.resetAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                          )
                        </span>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Quick URL switcher + mode toggle */}
              <form onSubmit={handleSubmitForm} className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full lg:w-auto">
                <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-200/80 border border-slate-200 shrink-0">
                  <button
                    type="button"
                    onClick={() => setMode('fast')}
                    className={`px-2.5 py-1.5 text-[12px] font-medium rounded-md cursor-pointer ${
                      mode === 'fast' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    Fast
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('deep')}
                    className={`px-2.5 py-1.5 text-[12px] font-medium rounded-md cursor-pointer ${
                      mode === 'deep' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    Deep
                  </button>
                </div>
                <input
                  type="text"
                  value={repoInput}
                  onChange={(e) => setRepoInput(e.target.value)}
                  placeholder="https://github.com/owner/repo"
                  aria-label="Switch GitHub repository URL"
                  className="flex-1 min-w-[200px] lg:w-72 px-3 py-2 text-[13px] font-mono rounded-lg border border-slate-200 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
                />
                <button
                  type="submit"
                  disabled={buildState.building}
                  className="px-4 py-2 text-[13px] font-medium text-slate-900 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {buildState.building ? 'Loading...' : 'Analyze'}
                </button>
              </form>
            </div>

            {/* Fatal build error */}
            {buildState.buildError && (
              <div className="border border-red-200 bg-red-50 rounded-xl px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-[14px] text-red-800">{buildState.buildError}</p>
                <button
                  type="button"
                  onClick={() => void handleRunBuild(repoInput)}
                  className="px-3.5 py-1.5 text-[13px] font-medium text-red-900 bg-white border border-red-200 rounded-lg hover:bg-red-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Retry
                </button>
              </div>
            )}

            {/* Partial failure: keep completed analysis and offer Retry simulation (2.4) */}
            {buildState.simulationError && snapshot && analysis && !buildState.building && (
              <div className="border border-amber-200 bg-amber-50 rounded-xl px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-[14px] font-medium text-amber-900">
                    Simulation failed — your repository analysis was preserved.
                  </p>
                  <p className="mt-0.5 text-[13px] text-amber-800">{buildState.simulationError}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void buildState.retrySimulation(snapshot, analysis, sessionId, mode)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[13px] font-medium text-amber-950 bg-white border border-amber-300 rounded-lg hover:bg-amber-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  Retry simulation
                </button>
              </div>
            )}

            {/* Live progressive build status */}
            {buildState.building && (
              <BuildProgressCard
                buildStage={buildState.buildStage}
                buildMessage={buildState.buildMessage}
                elapsedSec={buildState.elapsedSec}
                streamedChars={buildState.streamedChars}
                snapshot={snapshot}
                analysis={analysis}
                hasSimulation={Boolean(versionsState.simulation)}
                onCancel={buildState.cancelBuild}
              />
            )}

            {/* Segmented workspace tabs once data exists */}
            {(snapshot || analysis || versionsState.simulation) && (
              <>
                <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit max-w-full overflow-x-auto">
                  {[
                    { id: 'preview' as const, label: 'Live Preview', icon: Play, disabled: !versionsState.simulation },
                    { id: 'architecture' as const, label: 'Architecture', icon: Layers, disabled: !analysis },
                    { id: 'files' as const, label: 'Files', icon: FolderGit2, disabled: !snapshot },
                    { id: 'ask' as const, label: 'Ask', icon: MessageSquareText, disabled: !analysis },
                    { id: 'research' as const, label: 'Web Research', icon: Globe, disabled: !analysis },
                  ].map((tab) => {
                    const Icon = tab.icon;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        disabled={tab.disabled}
                        className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-[13px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                          activeTab === tab.id
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                {activeTab === 'preview' && snapshot && analysis && versionsState.simulation && (
                  <PreviewPane
                    snapshot={snapshot}
                    analysis={analysis}
                    simulation={versionsState.simulation}
                    versions={versionsState.versions}
                    activeVersionIndex={versionsState.activeIndex}
                    canUndo={versionsState.canUndo}
                    canRedo={versionsState.canRedo}
                    refining={versionsState.refining}
                    refineError={versionsState.refineError}
                    onRefine={handleRefine}
                    onUndo={versionsState.undo}
                    onRedo={versionsState.redo}
                    onSelectVersion={versionsState.selectVersion}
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
                    sessionId={sessionId}
                    selectedPath={selectedFilePath}
                    onSelectPath={setSelectedFilePath}
                  />
                )}

                {activeTab === 'ask' && snapshot && analysis && (
                  <AskRepoPanel
                    snapshot={snapshot}
                    analysis={analysis}
                    sessionId={sessionId}
                    onOpenFile={handleOpenFile}
                  />
                )}

                {activeTab === 'research' && snapshot && analysis && (
                  <ResearchPanel
                    snapshot={snapshot}
                    analysis={analysis}
                    research={researchState.research}
                    loading={researchState.researchLoading}
                    statusMessage={researchState.researchStatus}
                    error={researchState.researchError}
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
