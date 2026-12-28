import { ArrowRight, FolderGit2 } from 'lucide-react';
import type { HistoryEntry, SimulationMode } from '../../shared/types.ts';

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

interface HomeViewProps {
  repoInput: string;
  mode: SimulationMode;
  buildError: string | null;
  history: HistoryEntry[];
  inputRef: React.RefObject<HTMLInputElement | null>;
  onRepoInputChange: (val: string) => void;
  onModeChange: (mode: SimulationMode) => void;
  onSubmit: (e: React.FormEvent) => void;
  onSelectExample: (url: string) => void;
  onOpenHistoryEntry: (entry: HistoryEntry) => void;
  onOpenHistoryView: () => void;
}

export function HomeView({
  repoInput,
  mode,
  buildError,
  history,
  inputRef,
  onRepoInputChange,
  onModeChange,
  onSubmit,
  onSelectExample,
  onOpenHistoryEntry,
  onOpenHistoryView,
}: HomeViewProps) {
  return (
    <div className="max-w-4xl mx-auto pt-6 md:pt-14 pb-12">
      <h1 className="text-[clamp(2.25rem,4.5vw,3.5rem)] font-bold tracking-[-0.03em] leading-[1.08] text-slate-900 [text-wrap:balance]">
        Run any GitHub repo as a live interactive preview.
      </h1>
      <p className="mt-5 text-[16.5px] leading-[1.6] text-slate-600 max-w-[62ch]">
        Paste a public repository URL. RepoLens traces its import graph, extracts a verified architecture specification first, and builds a clickable sandbox preview you can test, inspect, and refine.
      </p>

      <form onSubmit={onSubmit} className="mt-9 space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5 p-2 bg-white border border-slate-200 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center gap-2.5 flex-1 px-3 py-1.5 min-w-0">
            <FolderGit2 className="w-5 h-5 text-slate-400 shrink-0" />
            <input
              ref={inputRef}
              type="text"
              value={repoInput}
              onChange={(e) => onRepoInputChange(e.target.value)}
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

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="text-[12.5px] text-slate-500">Mode:</span>
            <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-200/80 border border-slate-200">
              <button
                type="button"
                onClick={() => onModeChange('fast')}
                className={`px-3 py-1 text-[12.5px] font-medium rounded-md transition-colors cursor-pointer ${
                  mode === 'fast'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Fast
              </button>
              <button
                type="button"
                onClick={() => onModeChange('deep')}
                className={`px-3 py-1 text-[12.5px] font-medium rounded-md transition-colors cursor-pointer ${
                  mode === 'deep'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Deep
              </button>
            </div>
            <span className="text-[12px] text-slate-500">
              {mode === 'deep'
                ? 'Larger context, richer states & auto-repair (slower)'
                : 'Quick interactive preview with smart import tracing'}
            </span>
          </div>
        </div>

        {buildError && <p className="text-[13.5px] text-red-700">{buildError}</p>}
      </form>

      <div className="mt-10 pt-8 border-t border-slate-200">
        <h2 className="text-[13px] font-semibold text-slate-900">Try a public repository</h2>
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
          {EXAMPLE_REPOS.map((item) => (
            <button
              key={item.fullName}
              type="button"
              onClick={() => onSelectExample(item.url)}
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

      {history.length > 0 && (
        <div className="mt-10 pt-8 border-t border-slate-200">
          <div className="flex items-center justify-between">
            <h2 className="text-[13px] font-semibold text-slate-900">Recent simulations</h2>
            <button
              type="button"
              onClick={onOpenHistoryView}
              className="text-[13px] font-medium text-blue-700 hover:underline cursor-pointer"
            >
              View all ({history.length})
            </button>
          </div>
          <div className="mt-4 divide-y divide-slate-200 border border-slate-200 rounded-xl bg-white overflow-hidden">
            {history.slice(0, 4).map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => onOpenHistoryEntry(entry)}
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
                    {entry.versions && entry.versions.length > 1 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{entry.versions.length} versions</span>
                      </>
                    )}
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
  );
}
