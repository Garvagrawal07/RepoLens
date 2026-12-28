import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, FileCode, Folder, Loader2, Search } from 'lucide-react';
import type { RepoFile, RepoSnapshot } from '../../shared/types.ts';

interface FileExplorerProps {
  snapshot: RepoSnapshot;
  sessionId: string | null;
  selectedPath: string | null;
  onSelectPath: (path: string) => void;
}

export function FileExplorer({ snapshot, sessionId, selectedPath, onSelectPath }: FileExplorerProps) {
  const [filter, setFilter] = useState('');
  const [loadedFile, setLoadedFile] = useState<RepoFile | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingFull, setLoadingFull] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const keyFileMap = useMemo(() => {
    const map = new Map<string, RepoFile>();
    for (const f of snapshot.keyFiles) {
      map.set(f.path, f);
    }
    return map;
  }, [snapshot.keyFiles]);

  const activePath =
    selectedPath ||
    snapshot.keyFiles[0]?.path ||
    snapshot.tree.find((n) => n.type === 'blob')?.path ||
    null;

  const filteredTree = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const items = snapshot.tree.filter((node) => {
      if (!q) return true;
      return node.path.toLowerCase().includes(q);
    });
    return items.slice(0, 220);
  }, [snapshot.tree, filter]);

  useEffect(() => {
    if (!activePath) {
      setLoadedFile(null);
      setLoadingFull(false);
      return;
    }

    const cached = keyFileMap.get(activePath);
    const needsFullFetch = !cached || cached.truncated || cached.excerpted;

    // Show cached content right away if available, then upgrade to full file when truncated (2.1)
    if (cached) {
      setLoadedFile(cached);
      setError(null);
      setLoading(false);
    } else {
      setLoading(true);
      setError(null);
    }

    if (!needsFullFetch) {
      setLoadingFull(false);
      return;
    }

    let cancelled = false;
    if (cached) setLoadingFull(true);

    const params = new URLSearchParams({
      owner: snapshot.metadata.owner,
      repo: snapshot.metadata.name,
      branch: snapshot.metadata.defaultBranch,
      path: activePath,
    });
    if (sessionId) params.set('sessionId', sessionId);

    fetch(`/api/repo/file?${params.toString()}`)
      .then(async (res) => {
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(data.error || `HTTP ${res.status}`);
        }
        return (await res.json()) as RepoFile;
      })
      .then((file) => {
        if (!cancelled) {
          setLoadedFile(file);
          setLoading(false);
          setLoadingFull(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          if (!cached) {
            setError(err instanceof Error ? err.message : 'Unable to load file.');
          }
          setLoading(false);
          setLoadingFull(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activePath, keyFileMap, sessionId, snapshot.metadata.owner, snapshot.metadata.name, snapshot.metadata.defaultBranch]);

  const handleCopy = () => {
    if (!loadedFile?.content) return;
    navigator.clipboard.writeText(loadedFile.content).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }).catch(() => {});
  };

  const lines = loadedFile ? loadedFile.content.split('\n') : [];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[300px_1fr] border border-slate-200 rounded-xl bg-white overflow-hidden min-h-[600px]">
      {/* Left file tree */}
      <aside className="border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col max-h-[340px] lg:max-h-[680px]">
        <div className="p-3 border-b border-slate-200">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter repository files..."
              className="w-full pl-8 pr-3 py-1.5 text-[13px] rounded-md border border-slate-200 bg-slate-50 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 transition-colors"
            />
          </div>
          <div className="mt-2 flex items-center justify-between text-[11.5px] text-slate-500">
            <span className="tabular-nums">{snapshot.tree.length} entries</span>
            <span className="tabular-nums">{snapshot.keyFiles.length} analyzed</span>
          </div>
        </div>

        <div className="overflow-y-auto flex-1 py-1.5">
          {filteredTree.length === 0 ? (
            <p className="px-4 py-6 text-[13px] text-slate-500">No files match "{filter}".</p>
          ) : (
            filteredTree.map((node) => {
              const isDir = node.type === 'tree';
              const isSelected = activePath === node.path;
              const isAnalyzed = keyFileMap.has(node.path);
              const depth = Math.min(node.path.split('/').length - 1, 5);
              const fileName = node.path.split('/').pop() || node.path;

              return (
                <button
                  key={node.path}
                  type="button"
                  disabled={isDir}
                  onClick={() => !isDir && onSelectPath(node.path)}
                  title={node.path}
                  style={{ paddingLeft: `${12 + depth * 12}px` }}
                  className={`w-full pr-3 py-1.5 flex items-center gap-2 text-left text-[12.5px] font-mono transition-colors ${
                    isDir
                      ? 'text-slate-500 cursor-default'
                      : isSelected
                        ? 'bg-blue-50 text-blue-800 font-medium'
                        : 'text-slate-700 hover:bg-slate-50 cursor-pointer'
                  }`}
                >
                  {isDir ? (
                    <Folder className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                  ) : (
                    <FileCode
                      className={`w-3.5 h-3.5 shrink-0 ${isSelected ? 'text-blue-700' : 'text-slate-400'}`}
                    />
                  )}
                  <span className="truncate flex-1">{fileName}</span>
                  {isAnalyzed && !isDir && (
                    <span className="text-[10px] font-sans font-medium text-blue-700 shrink-0">
                      Read
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Right source viewer */}
      <div className="flex flex-col min-w-0 max-h-[680px]">
        <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-4">
          <div className="min-w-0 flex items-center gap-2">
            <span className="font-mono text-[12.5px] font-medium text-slate-900 truncate">
              {activePath || 'Select a file'}
            </span>
            {loadedFile && (
              <span className="text-[12px] text-slate-500 whitespace-nowrap shrink-0 tabular-nums">
                · {lines.length} lines
                {loadingFull
                  ? ' · loading full file...'
                  : loadedFile.truncated
                    ? ' (capped)'
                    : ''}
              </span>
            )}
          </div>
          {loadedFile && (
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[12px] font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          )}
        </div>

        <div className="flex-1 overflow-auto bg-white">
          {loading ? (
            <div className="flex items-center justify-center gap-2.5 h-64 text-[13.5px] text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
              Fetching full file from GitHub...
            </div>
          ) : error ? (
            <div className="p-6 text-[13.5px] text-red-700">{error}</div>
          ) : !loadedFile ? (
            <div className="p-6 text-[13.5px] text-slate-500">
              Choose a file on the left to inspect its source code.
            </div>
          ) : (
            <table className="w-full border-collapse font-mono text-[12px] leading-[1.65]">
              <tbody>
                {lines.map((line, idx) => (
                  <tr key={idx} className="hover:bg-slate-50">
                    <td className="select-none text-right pr-4 pl-4 text-slate-400 tabular-nums align-top w-12">
                      {idx + 1}
                    </td>
                    <td className="pr-5 text-slate-800 whitespace-pre">{line || ' '}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
