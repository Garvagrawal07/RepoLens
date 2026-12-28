import { Clock, Trash2 } from 'lucide-react';
import type { HistoryEntry } from '../../shared/types.ts';

function formatCompactNumber(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k`;
  return String(n);
}

interface HistoryViewProps {
  history: HistoryEntry[];
  onOpenEntry: (entry: HistoryEntry) => void;
  onRemoveEntry: (id: string) => void;
  onStartNew: () => void;
}

export function HistoryView({ history, onOpenEntry, onRemoveEntry, onStartNew }: HistoryViewProps) {
  return (
    <div className="max-w-5xl mx-auto">
      <div className="flex items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <h1 className="text-[28px] font-bold tracking-tight text-slate-900">
            Saved simulations
          </h1>
          <p className="mt-1 text-[14.5px] text-slate-600">
            Up to 40 repositories stored locally in IndexedDB with their full version history.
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
            onClick={onStartNew}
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
                onClick={() => onOpenEntry(entry)}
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
                  {entry.mode && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">{entry.mode}</span>
                    </>
                  )}
                  {entry.versions && entry.versions.length > 1 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{entry.versions.length} versions</span>
                    </>
                  )}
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
                  onClick={() => onOpenEntry(entry)}
                  className="px-3.5 py-1.5 text-[13px] font-medium text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  Open
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveEntry(entry.id)}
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
  );
}
