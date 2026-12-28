import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Download,
  GitCompare,
  Loader2,
  Maximize2,
  Minimize2,
  Monitor,
  Play,
  Redo2,
  RotateCw,
  Send,
  Smartphone,
  Tablet,
  Undo2,
  Wrench,
} from 'lucide-react';
import type {
  RepoAnalysis,
  RepoSnapshot,
  SimulationResult,
  SimulationVersion,
} from '../../shared/types.ts';
import { withCsp, withPreviewSandbox } from '../lib/sandbox.ts';
import { DiffView } from './DiffView.tsx';

type ViewportSize = 'desktop' | 'tablet' | 'mobile';
type PaneMode = 'preview' | 'source' | 'diff';

interface PreviewPaneProps {
  snapshot: RepoSnapshot;
  analysis: RepoAnalysis;
  simulation: SimulationResult;
  versions: SimulationVersion[];
  activeVersionIndex: number;
  canUndo: boolean;
  canRedo: boolean;
  refining: boolean;
  refineError: string | null;
  onRefine: (instruction: string) => Promise<boolean>;
  onUndo: () => void;
  onRedo: () => void;
  onSelectVersion: (index: number) => void;
  onOpenFile: (path: string) => void;
}

export function PreviewPane({
  snapshot,
  analysis,
  simulation,
  versions,
  activeVersionIndex,
  canUndo,
  canRedo,
  refining,
  refineError,
  onRefine,
  onUndo,
  onRedo,
  onSelectVersion,
  onOpenFile,
}: PreviewPaneProps) {
  const [viewport, setViewport] = useState<ViewportSize>('desktop');
  const [paneMode, setPaneMode] = useState<PaneMode>('preview');
  const [expanded, setExpanded] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [instruction, setInstruction] = useState('');
  const [copiedHtml, setCopiedHtml] = useState(false);
  const [runtimeErrors, setRuntimeErrors] = useState<string[]>([]);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  // Reset captured runtime errors when simulation version changes or reloads
  useEffect(() => {
    setRuntimeErrors([]);
  }, [simulation.generatedAt, reloadKey]);

  // Listen for sandboxed runtime error reports posted from the preview iframe (1.4)
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) return;
      const data = event.data as { type?: string; message?: string; line?: number } | null;
      if (!data || data.type !== 'repolens-runtime-error' || typeof data.message !== 'string') return;
      const label = data.line ? `${data.message.slice(0, 200)} (line ${data.line})` : data.message.slice(0, 200);
      setRuntimeErrors((prev) => (prev.includes(label) ? prev : [...prev.slice(-4), label]));
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  const previewWidthClass = useMemo(() => {
    if (viewport === 'mobile') return 'w-[390px] max-w-full mx-auto border-x border-slate-200';
    if (viewport === 'tablet') return 'w-[768px] max-w-full mx-auto border-x border-slate-200';
    return 'w-full';
  }, [viewport]);

  const previousVersion = activeVersionIndex > 0 ? versions[activeVersionIndex - 1] : null;
  const activeVersion = versions[activeVersionIndex];

  const handleDownload = () => {
    // Downloaded HTML uses strict CSP only (no preview postMessage bridge)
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

  // Phase 2.2: Clear input ONLY after refinement succeeds so typed text is never lost on failure
  const handleSubmitRefine = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = instruction.trim();
    if (!trimmed || refining) return;
    const ok = await onRefine(trimmed);
    if (ok) setInstruction('');
  };

  const handleFixRuntimeErrors = async () => {
    if (runtimeErrors.length === 0 || refining) return;
    const prompt = `Fix these runtime JavaScript errors observed inside the preview without breaking any working controls: ${runtimeErrors.join(' | ')}`;
    await onRefine(prompt);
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
          {/* Version Undo / Redo */}
          {versions.length > 1 && (
            <div className="hidden sm:flex items-center bg-slate-800 rounded-md p-0.5 mr-1">
              <button
                type="button"
                onClick={onUndo}
                disabled={!canUndo}
                title="Undo to previous version"
                className="p-1.5 rounded text-slate-300 hover:text-white disabled:opacity-35 transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <select
                value={activeVersionIndex}
                onChange={(e) => onSelectVersion(Number(e.target.value))}
                aria-label="Select simulation version"
                className="bg-transparent text-[11.5px] font-mono text-slate-200 px-1 focus:outline-none cursor-pointer"
              >
                {versions.map((v, i) => (
                  <option key={v.id} value={i} className="bg-slate-900 text-slate-200">
                    {v.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={onRedo}
                disabled={!canRedo}
                title="Redo to next version"
                className="p-1.5 rounded text-slate-300 hover:text-white disabled:opacity-35 transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Viewport switcher */}
          <div className="hidden md:flex items-center bg-slate-800 rounded-md p-0.5 mr-1">
            {(['desktop', 'tablet', 'mobile'] as const).map((vp) => {
              const Icon = vp === 'desktop' ? Monitor : vp === 'tablet' ? Tablet : Smartphone;
              return (
                <button
                  key={vp}
                  type="button"
                  onClick={() => {
                    setPaneMode('preview');
                    setViewport(vp);
                  }}
                  title={`${vp} preview`}
                  className={`p-1.5 rounded transition-colors cursor-pointer ${
                    paneMode === 'preview' && viewport === vp
                      ? 'bg-slate-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            title="Restart simulation"
            className="inline-flex items-center gap-1 px-2 py-1.5 text-[12px] text-slate-300 hover:text-white hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>

          {previousVersion && (
            <button
              type="button"
              onClick={() => setPaneMode((m) => (m === 'diff' ? 'preview' : 'diff'))}
              title="Compare with previous version"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[12px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                paneMode === 'diff'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800'
              }`}
            >
              <GitCompare className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Diff</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setPaneMode((m) => (m === 'source' ? 'preview' : 'source'))}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[12px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              paneMode === 'source'
                ? 'bg-blue-600 text-white'
                : 'text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{paneMode === 'source' ? 'Preview' : 'HTML'}</span>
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

      {/* Live runtime error banner reported via sandboxed postMessage */}
      {runtimeErrors.length > 0 && paneMode === 'preview' && (
        <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-3 text-[12.5px] text-amber-900">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
            <span className="truncate">Runtime error detected: {runtimeErrors[0]}</span>
          </div>
          <button
            type="button"
            disabled={refining}
            onClick={handleFixRuntimeErrors}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[12px] font-medium bg-white border border-amber-300 rounded-md text-amber-900 hover:bg-amber-100 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Wrench className="w-3 h-3" />
            Fix with AI
          </button>
        </div>
      )}

      {/* Preview body */}
      <div className={`relative bg-slate-100 ${expanded ? 'flex-1 min-h-0' : 'h-[620px] lg:h-[680px]'}`}>
        {refining && (
          <div className="absolute inset-0 z-20 bg-white/80 backdrop-blur-[2px] flex flex-col items-center justify-center gap-3">
            <Loader2 className="w-6 h-6 text-blue-700 animate-spin" />
            <p className="text-[14px] font-medium text-slate-900">Updating simulation with source context...</p>
          </div>
        )}

        {paneMode === 'diff' && previousVersion && activeVersion ? (
          <DiffView
            beforeLabel={previousVersion.label}
            afterLabel={activeVersion.label}
            beforeText={previousVersion.html}
            afterText={activeVersion.html}
          />
        ) : paneMode === 'source' ? (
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
              ref={iframeRef}
              key={`${reloadKey}-${simulation.generatedAt}`}
              title={`Interactive simulation of ${analysis.appName}`}
              srcDoc={withPreviewSandbox(simulation.html)}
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
              placeholder="Refine this simulation (source files & spec are sent for targeted edits)..."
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

          {refineError && <p className="mt-2 text-[12.5px] text-red-700">{refineError}</p>}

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
        <div
          className="fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-[2px]"
          onClick={() => setExpanded(false)}
        />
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
          <p className="mt-2 text-[13.5px] leading-relaxed text-slate-600">{simulation.summary}</p>
          <p className="mt-3 text-[12px] text-slate-500 tabular-nums">
            {snapshot.keyFiles.length} files read
            {snapshot.selectionSummary?.followedImports
              ? ` · ${snapshot.selectionSummary.followedImports} imports traced`
              : ''}
            {simulation.mode ? ` · ${simulation.mode === 'deep' ? 'Deep' : 'Fast'} mode` : ''}
          </p>
          {simulation.verification && (
            <p className="mt-1.5 text-[12px] text-slate-600 tabular-nums">
              {simulation.verification.totalControls > 0
                ? `${simulation.verification.matchedControls}/${simulation.verification.totalControls} spec controls present`
                : 'Syntax & sandbox checked'}
              {simulation.repaired ? ' · auto-repaired' : ''}
              {simulation.patchApplied ? ' · surgical patch' : ''}
            </p>
          )}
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
