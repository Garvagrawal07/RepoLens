import { useState } from 'react';
import { ExternalLink, Globe, Loader2, Search } from 'lucide-react';
import type { RepoAnalysis, RepoSnapshot, ResearchResult } from '../../shared/types.ts';
import { MarkdownView } from './MarkdownView.tsx';

interface ResearchPanelProps {
  snapshot: RepoSnapshot;
  analysis: RepoAnalysis;
  research: ResearchResult | null;
  loading: boolean;
  statusMessage: string | null;
  error: string | null;
  onRunResearch: (focusQuery?: string) => void;
}

export function ResearchPanel({
  snapshot,
  analysis,
  research,
  loading,
  statusMessage,
  error,
  onRunResearch,
}: ResearchPanelProps) {
  const [focusQuery, setFocusQuery] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    onRunResearch(focusQuery.trim() || undefined);
  };

  const quickTopics = [
    'Compare against top alternatives',
    'Recent releases and ecosystem adoption',
    'Performance and production trade-offs',
  ];

  return (
    <div className="space-y-6">
      <section className="border border-slate-200 rounded-xl bg-white p-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="max-w-2xl">
            <h2 className="text-[18px] font-semibold tracking-tight text-slate-900">
              Web research & cited context
            </h2>
            <p className="mt-1 text-[14px] text-slate-600">
              Run live Google Search-grounded research on {snapshot.metadata.fullName} to uncover real-world adoption, trade-offs, and ecosystem alternatives with source citations.
            </p>
          </div>
          <span className="text-[12px] text-slate-500 whitespace-nowrap">
            Powered by Gemini with Google Search
          </span>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={focusQuery}
              onChange={(e) => setFocusQuery(e.target.value)}
              disabled={loading}
              placeholder={`Optional focus (e.g., How does ${analysis.appName} compare in production?)`}
              className="w-full pl-10 pr-4 py-2.5 text-[14px] rounded-lg border border-slate-200 bg-slate-50 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 disabled:opacity-60 transition-colors"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-[13.5px] font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Globe className="w-4 h-4" />}
            {loading ? 'Researching...' : research ? 'Run again' : 'Run web research'}
          </button>
        </form>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-[12px] text-slate-500">Suggested angles:</span>
          {quickTopics.map((topic) => (
            <button
              key={topic}
              type="button"
              disabled={loading}
              onClick={() => {
                setFocusQuery(topic);
                onRunResearch(topic);
              }}
              className="px-2.5 py-1 text-[12px] text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap disabled:opacity-50 cursor-pointer"
            >
              {topic}
            </button>
          ))}
        </div>
      </section>

      {error && (
        <div className="border border-red-200 bg-red-50 rounded-xl px-5 py-4 text-[13.5px] text-red-800">
          {error}
        </div>
      )}

      {loading && (
        <div className="border border-slate-200 bg-white rounded-xl p-8 flex items-center gap-3 text-[14px] text-slate-700">
          <Loader2 className="w-5 h-5 animate-spin text-blue-700 shrink-0" />
          <span>{statusMessage || 'Gathering live search results and synthesizing findings...'}</span>
        </div>
      )}

      {research && !loading && (
        <div className="grid grid-cols-1 xl:grid-cols-[1fr_320px] gap-6 items-start">
          <article className="border border-slate-200 rounded-xl bg-white p-6 md:p-8">
            <div className="pb-4 mb-5 border-b border-slate-200">
              <p className="text-[12.5px] text-slate-500">
                Research brief · {new Date(research.generatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </p>
              <h3 className="mt-1 text-[18px] font-semibold text-slate-900">{research.query}</h3>
            </div>
            <MarkdownView content={research.report} />
          </article>

          <aside className="border border-slate-200 rounded-xl bg-white divide-y divide-slate-200">
            <div className="p-5">
              <h4 className="text-[13.5px] font-semibold text-slate-900">
                Cited sources ({research.sources.length})
              </h4>
              {research.sources.length === 0 ? (
                <p className="mt-2.5 text-[13px] text-slate-500">
                  No direct source links were returned for this query.
                </p>
              ) : (
                <ul className="mt-3 space-y-3">
                  {research.sources.map((src, idx) => {
                    let hostname = src.url;
                    try {
                      hostname = new URL(src.url).hostname.replace(/^www\./, '');
                    } catch {
                      // keep full url
                    }
                    return (
                      <li key={src.url} className="text-[13px]">
                        <a
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="group flex items-start gap-2 text-slate-800 hover:text-blue-700 transition-colors"
                        >
                          <span className="font-mono text-[11px] text-slate-400 tabular-nums pt-0.5 shrink-0">
                            {idx + 1}.
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block font-medium leading-snug group-hover:underline line-clamp-2">
                              {src.title}
                            </span>
                            <span className="mt-0.5 flex items-center gap-1 text-[11.5px] text-slate-500 truncate">
                              <span className="truncate">{hostname}</span>
                              <ExternalLink className="w-3 h-3 shrink-0" />
                            </span>
                          </span>
                        </a>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {research.searchQueries.length > 0 && (
              <div className="p-5">
                <h4 className="text-[13.5px] font-semibold text-slate-900">Search queries used</h4>
                <ul className="mt-2.5 space-y-1.5 text-[12.5px] text-slate-600">
                  {research.searchQueries.map((q) => (
                    <li key={q} className="leading-snug">
                      {q}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
