import { ArrowUpRight } from 'lucide-react';
import type { RepoAnalysis, RepoSnapshot } from '../../shared/types.ts';

interface ArchitectureViewProps {
  snapshot: RepoSnapshot;
  analysis: RepoAnalysis;
  onOpenFile: (path: string) => void;
}

const LAYER_LABELS: Record<string, string> = {
  entry: 'Entry',
  ui: 'Interface',
  logic: 'Core Logic',
  data: 'Data & State',
  infra: 'Config & Infra',
};

export function ArchitectureView({ snapshot, analysis, onOpenFile }: ArchitectureViewProps) {
  const totalBytes = Object.values(snapshot.languages).reduce((sum, v) => sum + v, 0);
  const languageRows = Object.entries(snapshot.languages)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);

  return (
    <div className="space-y-8">
      {/* Summary & Language composition */}
      <section className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-6 items-start">
        <div className="border border-slate-200 rounded-xl bg-white p-6">
          <p className="text-[13px] text-slate-500">
            {analysis.appType.replace('-', ' ')} · {analysis.entryPoints.length} entry points
          </p>
          <h2 className="mt-1.5 text-[24px] font-semibold tracking-tight text-slate-900">
            {analysis.appName}
          </h2>
          <p className="mt-1 text-[15px] text-slate-600">{analysis.tagline}</p>
          <p className="mt-4 text-[14.5px] leading-[1.68] text-slate-700 max-w-[70ch]">
            {analysis.summary}
          </p>

          <div className="mt-5 pt-4 border-t border-slate-200 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-slate-600">
            <span className="font-medium text-slate-900">Stack:</span>
            {analysis.techStack.map((tech, idx) => (
              <span key={tech} className="inline-flex items-center gap-2">
                {idx > 0 && <span aria-hidden="true" className="text-slate-300">·</span>}
                <span>{tech}</span>
              </span>
            ))}
          </div>
        </div>

        <aside className="border border-slate-200 rounded-xl bg-white p-6">
          <h3 className="text-[14px] font-semibold text-slate-900">Language breakdown</h3>
          {languageRows.length === 0 ? (
            <p className="mt-3 text-[13px] text-slate-500">{snapshot.metadata.language}</p>
          ) : (
            <div className="mt-4 space-y-3">
              {languageRows.map(([lang, bytes]) => {
                const pct = totalBytes > 0 ? Math.round((bytes / totalBytes) * 1000) / 10 : 0;
                return (
                  <div key={lang}>
                    <div className="flex items-center justify-between text-[13px]">
                      <span className="text-slate-800">{lang}</span>
                      <span className="font-mono text-[12px] text-slate-500 tabular-nums">
                        {pct.toFixed(1)}%
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-slate-800"
                        style={{ width: `${Math.max(pct, 2)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {analysis.entryPoints.length > 0 && (
            <div className="mt-5 pt-4 border-t border-slate-200">
              <h4 className="text-[13px] font-semibold text-slate-900">Entry points</h4>
              <div className="mt-2 space-y-1.5">
                {analysis.entryPoints.map((filePath) => (
                  <button
                    key={filePath}
                    type="button"
                    onClick={() => onOpenFile(filePath)}
                    className="w-full text-left font-mono text-[12px] text-blue-700 hover:underline truncate cursor-pointer flex items-center gap-1"
                  >
                    <span className="truncate">{filePath}</span>
                    <ArrowUpRight className="w-3 h-3 shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </aside>
      </section>

      {/* Core Flow */}
      <section className="border border-slate-200 rounded-xl bg-white overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h3 className="text-[16px] font-semibold text-slate-900">Core execution and user flow</h3>
        </div>
        <div className="divide-y divide-slate-200">
          {analysis.coreFlows.map((step) => (
            <div
              key={step.order}
              className="px-6 py-4 grid grid-cols-1 md:grid-cols-[56px_220px_1fr_auto] gap-2 md:gap-4 items-baseline"
            >
              <span className="font-mono text-[13px] text-slate-400 tabular-nums">
                {String(step.order).padStart(2, '0')}.
              </span>
              <h4 className="text-[14.5px] font-semibold text-slate-900">{step.title}</h4>
              <p className="text-[14px] leading-relaxed text-slate-600">{step.description}</p>
              {step.fileRef && (
                <button
                  type="button"
                  onClick={() => onOpenFile(step.fileRef)}
                  className="font-mono text-[12px] text-blue-700 hover:underline whitespace-nowrap text-left md:text-right cursor-pointer"
                >
                  {step.fileRef}
                </button>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Architecture modules table */}
      <section className="border border-slate-200 rounded-xl bg-white overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h3 className="text-[16px] font-semibold text-slate-900">Architecture modules</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[12px] font-medium text-slate-500">
                <th className="px-6 py-2.5">Layer</th>
                <th className="px-6 py-2.5">Module</th>
                <th className="px-6 py-2.5">Responsibility</th>
                <th className="px-6 py-2.5">Source file</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-[13.5px]">
              {analysis.architectureNodes.map((node) => (
                <tr key={node.id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="px-6 py-3 text-slate-500 whitespace-nowrap">
                    {LAYER_LABELS[node.layer] || node.layer}
                  </td>
                  <td className="px-6 py-3 font-medium text-slate-900 whitespace-nowrap">
                    {node.name}
                  </td>
                  <td className="px-6 py-3 text-slate-600">{node.role}</td>
                  <td className="px-6 py-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onOpenFile(node.fileRef)}
                      className="font-mono text-[12px] text-blue-700 hover:underline cursor-pointer"
                    >
                      {node.fileRef}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Architectural observations */}
      {analysis.keyInsights.length > 0 && (
        <section className="border border-slate-200 rounded-xl bg-white p-6">
          <h3 className="text-[16px] font-semibold text-slate-900">Key architectural notes</h3>
          <ul className="mt-4 space-y-2.5 text-[14px] leading-relaxed text-slate-700 list-disc pl-5 marker:text-slate-400">
            {analysis.keyInsights.map((insight, idx) => (
              <li key={idx}>{insight}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
