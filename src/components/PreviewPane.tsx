import { useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  Loader2,
  Maximize2,
  Minimize2,
  Monitor,
  Play,
  RotateCw,
  Send,
  Smartphone,
  Tablet,
} from 'lucide-react';
import type { RepoAnalysis, RepoSnapshot, SimulationResult } from '../../shared/types.ts';
import { withCsp } from '../lib/sandbox.ts';

type ViewportSize = 'desktop' | 'tablet' | 'mobile';

interface PreviewPaneProps {
  snapshot: RepoSnapshot;
  analysis: RepoAnalysis;
  simulation: SimulationResult;
  refining: boolean;
  refineError: string | null;
  onRefine: (instruction: string) => void;
  onOpenFile: (path: string) => void;
}

export function PreviewPane({
  snapshot,
  analysis,
  simulation,
  refining,
  refineError,
  onRefine,
  onOpenFile,
}: PreviewPaneProps) {
  const [viewport, setViewport] = useState<ViewportSize>('desktop');
  const [showSource, setShowSource] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [instruction, setInstruction] = useState('');
  const [copiedHtml, setCopiedHtml] = useState(false);

  const previewWidthClass = useMemo(() => {
    if (viewport === 'mobile') return 'w-[390px] max-w-full mx-auto border-x border-slate-200';
    if (viewport === 'tablet') return 'w-[768px] max-w-full mx-auto border-x border-slate-200';
    return 'w-full';
  }, [viewport]);

  const handleDownload = () => {
    const blob = new Blob([withCsp(simulation.html)], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${snapshot.metadata.name.toLowerCase().replace(/[^a-z0-9-_]/g, '-')}-simulation.html`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleCopyHtml = () => {
    navigator.clipboard.writeText(simulation.html).then(() => {
      setCopiedHtml(true);
      setTimeout(() => setCopiedHtml(false), 1600);
    }).catch(() => {});
  };

  const handleSubmitRefine = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = instruction.trim();
    if (!trimmed || refining) return;
    onRefine(trimmed);
    setInstruction('');
  };

  const iframeFrame = (
    <div
      className={`flex flex-col border border-slate-200 bg-white overflow-hidden ${
        expanded ? 'fixed inset-3 z-50 rounded-xl shadow-2xl' : 'rounded-xl'
      }`}
    >
      {/* Embedded preview browser chrome */}
      <div className="px-3.5 py-2.5 bg-slate-900 text-slate-200 flex items-center justify-between gap-3 flex-wrap sm:flex-nowrap">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="hidden sm:flex items-center gap-1.5 shrink-0" aria-hidden="true">
            <span className="w-2.5 h-2.5 rounded-full bg-slate-600" />
            <span className="w-2.5 h-2.5 rounded-full bg-slate-600" />
            <span className="w-2.5 h-2.5 rounded-full bg-slate-600" />
          </div>
          <div className="flex items-center gap-2 min-w-0 flex-1 max-w-md bg-slate-800 border border-slate-700/80 rounded-md px-2.5 py-1">
            <Play className="w-3 h-3 text-slate-400 shrink-0" />
            <span className="font-mono text-[11.5px] text-slate-200 truncate">
              sandbox://{snapshot.metadata.fullName}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {/* Viewport switcher */}
          <div className="hidden md:flex items-center bg-slate-800 rounded-md p-0.5 mr-1">
            <button
              type="button"
              onClick={() => {
                setShowSource(false);
                setViewport('desktop');
              }}
              title="Desktop preview"
              className={`p-1.5 rounded transition-colors cursor-pointer ${
                !showSource && viewport === 'desktop'
                  ? 'bg-slate-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setShowSource(false);
                setViewport('tablet');
              }}
              title="Tablet preview"
              className={`p-1.5 rounded transition-colors cursor-pointer ${
                !showSource && viewport === 'tablet'
                  ? 'bg-slate-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Tablet className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setShowSource(false);
                setViewport('mobile');
              }}
              title="Mobile preview"
              className={`p-1.5 rounded transition-colors cursor-pointer ${
                !showSource && viewport === 'mobile'
                  ? 'bg-slate-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            title="Restart simulation"
            className="inline-flex items-center gap-1 px-2 py-1.5 text-[12px] text-slate-300 hover:text-white hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setShowSource((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[12px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showSource
                ? 'bg-blue-600 text-white'
                : 'text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{showSource ? 'Preview' : 'HTML'}</span>
          </button>

          <button
            type="button"
            onClick={handleDownload}
            title="Download standalone HTML simulation"
            className="inline-flex items-center gap-1.5 px-2 py-1.5 text-[12px] text-slate-300 hover:text-white hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            title={expanded ? 'Exit fullscreen' : 'Expand preview'}
            className="inline-flex items-center gap-1.5 px-2 py-1.5 text-[12px] text-slate-300 hover:text-white hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Preview body */}
      <div className={`relative bg-slate-100 ${expanded ? 'flex-1 min-h-0' : 'h-[620px] lg:h-[680px]'}`}>
        {refining && (
          <div className="absolute inset-0 z-20 bg-white/80 backdrop-blur-[2px] flex flex-col items-center justify-center gap-3">
            <Loader2 className="w-6 h-6 text-blue-700 animate-spin" />
            <p className="text-[14px] font-medium text-slate-900">Updating interactive simulation...</p>
          </div>
        )}

        {showSource ? (
          <div className="h-full flex flex-col bg-slate-950">
            <div className="px-4 py-2 border-b border-slate-800 flex items-center justify-between text-[12px] text-slate-400">
              <span className="font-mono">{snapshot.metadata.name}-simulation.html</span>
              <button
                type="button"
                onClick={handleCopyHtml}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-slate-800 text-slate-200 hover:bg-slate-700 transition-colors cursor-pointer"
              >
                {copiedHtml ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedHtml ? 'Copied' : 'Copy HTML'}
              </button>
            </div>
            <pre className="flex-1 overflow-auto p-4 font-mono text-[12px] leading-relaxed text-slate-200">
              <code>{simulation.html}</code>
            </pre>
          </div>
        ) : (
          <div className={`h-full bg-white ${previewWidthClass}`}>
            <iframe
              key={`${reloadKey}-${simulation.generatedAt}`}
              title={`Interactive simulation of ${analysis.appName}`}
              srcDoc={withCsp(simulation.html)}
              sandbox="allow-scripts allow-forms"
              className="w-full h-full border-0 bg-white"
            />
          </div>
        )}
      </div>

      {/* Refine bar tucked beneath chrome */}
      {!expanded && (
        <div className="px-4 py-3 border-t border-slate-200 bg-white">
          <form onSubmit={handleSubmitRefine} className="flex items-center gap-2.5">
            <input
              type="text"
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              disabled={refining}
              placeholder="Refine this simulation (e.g., Add a dark mode toggle, simulate error states, load more records)..."
              className="flex-1 min-w-0 px-3.5 py-2 text-[13.5px] rounded-lg border border-slate-200 bg-slate-50 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 disabled:opacity-60 transition-colors"
            />
            <button
              type="submit"
              disabled={refining || !instruction.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {refining ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              Update
            </button>
          </form>

          {refineError && (
            <p className="mt-2 text-[12.5px] text-red-700">{refineError}</p>
          )}

          {analysis.refinementSuggestions.length > 0 && (
            <div className="mt-2.5 flex items-center gap-2 overflow-x-auto pb-0.5">
              <span className="text-[12px] text-slate-500 whitespace-nowrap shrink-0">Try:</span>
              {analysis.refinementSuggestions.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={refining}
                  onClick={() => onRefine(prompt)}
                  className="px-2.5 py-1 text-[12px] text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
                >
                  {prompt}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );

  if (expanded) {
    return (
      <>
        <div className="fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-[2px]" onClick={() => setExpanded(false)} />
        {iframeFrame}
      </>
    );
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[1fr_320px] gap-6 items-start">
      {iframeFrame}

      {/* Right-hand companion guide */}
      <aside className="border border-slate-200 rounded-xl bg-white divide-y divide-slate-200">
        <div className="p-5">
          <h3 className="text-[14px] font-semibold text-slate-900">About this simulation</h3>
          <p className="mt-2 text-[13.5px] leading-relaxed text-slate-600">
            {simulation.summary}
          </p>
          <p className="mt-3 text-[12px] text-slate-500">
            Simulated from {snapshot.keyFiles.length} repository files · Isolated client-side preview
          </p>
        </div>

        {simulation.interactiveHints.length > 0 && (
          <div className="p-5">
            <h4 className="text-[13px] font-semibold text-slate-900">Things to try</h4>
            <ol className="mt-3 space-y-2.5">
              {simulation.interactiveHints.map((hint, idx) => (
                <li key={idx} className="flex gap-2.5 text-[13px] leading-snug text-slate-600">
                  <span className="font-mono text-[11.5px] text-slate-400 tabular-nums pt-0.5 shrink-0">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <span>{hint}</span>
                </li>
              ))}
            </ol>
          </div>
        )}

        <div className="p-5">
          <h4 className="text-[13px] font-semibold text-slate-900">Core flow covered</h4>
          <div className="mt-3 space-y-3">
            {analysis.coreFlows.slice(0, 5).map((step) => (
              <div key={step.order} className="text-[13px]">
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {step.order}.
                  </span>
                  <span className="font-medium text-slate-800">{step.title}</span>
                </div>
                {step.fileRef && (
                  <button
                    type="button"
                    onClick={() => onOpenFile(step.fileRef)}
                    className="mt-0.5 ml-5 font-mono text-[11.5px] text-blue-700 hover:underline truncate max-w-full block cursor-pointer"
                  >
                    {step.fileRef}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </aside>
    </div>
  );
}
