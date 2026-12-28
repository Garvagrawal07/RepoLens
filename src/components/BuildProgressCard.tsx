import { CheckCircle2, Loader2 } from 'lucide-react';
import type { RepoAnalysis, RepoSnapshot } from '../../shared/types.ts';
import type { BuildStage } from '../hooks/useRepoBuild.ts';

interface BuildProgressCardProps {
  buildStage: BuildStage;
  buildMessage: string;
  elapsedSec: number;
  streamedChars: number;
  snapshot: RepoSnapshot | null;
  analysis: RepoAnalysis | null;
  hasSimulation: boolean;
  onCancel: () => void;
}

export function BuildProgressCard({
  buildStage,
  buildMessage,
  elapsedSec,
  streamedChars,
  snapshot,
  analysis,
  hasSimulation,
  onCancel,
}: BuildProgressCardProps) {
  const steps = [
    { key: 'fetching', label: 'Trace import graph & files', done: Boolean(snapshot) },
    { key: 'analyzing', label: 'Analyze verified spec', done: Boolean(analysis) },
    { key: 'generating', label: 'Build & check preview', done: hasSimulation },
  ];

  return (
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
              {streamedChars > 0 ? ` · ${(streamedChars / 1024).toFixed(1)} KB generated` : ''}
              {snapshot?.selectionSummary
                ? ` · ${snapshot.selectionSummary.filesSelected} files (${snapshot.selectionSummary.followedImports} imports followed)`
                : ''}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="px-3 py-1.5 text-[12.5px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Cancel
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 border-t border-slate-200">
        {steps.map((step, idx) => {
          const active =
            !step.done &&
            ((step.key === 'fetching' && buildStage === 'fetching') ||
              (step.key === 'analyzing' && Boolean(snapshot) && !analysis) ||
              (step.key === 'generating' && Boolean(analysis) && !hasSimulation));
          return (
            <div key={step.key} className="flex items-center gap-2.5 text-[13.5px]">
              {step.done ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              ) : active ? (
                <Loader2 className="w-4 h-4 text-blue-700 animate-spin shrink-0" />
              ) : (
                <span className="font-mono text-[12px] text-slate-400 w-4 text-center shrink-0 tabular-nums">
                  {idx + 1}
                </span>
              )}
              <span
                className={
                  step.done
                    ? 'text-slate-900 font-medium'
                    : active
                      ? 'text-blue-800 font-medium'
                      : 'text-slate-500'
                }
              >
                {step.label}
              </span>
            </div>
          );
        })}
      </div>

      {analysis && (
        <div className="pt-4 border-t border-slate-200 space-y-2">
          <p className="text-[13.5px] font-semibold text-slate-900">
            {analysis.appName} — <span className="font-normal text-slate-600">{analysis.tagline}</span>
          </p>
          <p className="text-[13.5px] text-slate-600 max-w-[74ch]">{analysis.summary}</p>
          <p className="text-[12px] text-slate-500 tabular-nums">
            {analysis.screens.length} screens · {analysis.controls.length} interactive controls ·{' '}
            {analysis.verifiedFileRefs ?? 0}/{analysis.totalFileRefs ?? 0} file references verified
          </p>
        </div>
      )}
    </section>
  );
}
