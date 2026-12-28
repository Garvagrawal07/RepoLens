import { useState } from 'react';
import { Loader2, MessageSquareText, Send } from 'lucide-react';
import type { AskCitation, AskMessage, RepoAnalysis, RepoSnapshot } from '../../shared/types.ts';

interface AskRepoPanelProps {
  snapshot: RepoSnapshot;
  analysis: RepoAnalysis;
  sessionId: string | null;
  onOpenFile: (path: string) => void;
}

const SUGGESTED_QUESTIONS = [
  'Where is the main entry point and how does startup work?',
  'How does state or data flow between modules?',
  'Which external services or APIs are required in production?',
  'What are the key files to read first to understand this repo?',
];

export function AskRepoPanel({ snapshot, analysis, sessionId, onOpenFile }: AskRepoPanelProps) {
  const [messages, setMessages] = useState<AskMessage[]>([]);
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = async (rawQ: string) => {
    const trimmed = rawQ.trim();
    if (!trimmed || loading) return;

    const userMsg: AskMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: trimmed,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/repo/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          question: trimmed,
          snapshot,
          analysis,
        }),
      });
      const data = (await res.json()) as {
        answer?: string;
        citations?: AskCitation[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Could not answer question.');

      const botMsg: AskMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: data.answer || 'No answer returned.',
        citations: data.citations ?? [],
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, botMsg]);
      setQuestion('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach server.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="border border-slate-200 rounded-xl bg-white overflow-hidden">
      <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
        <div>
          <h2 className="text-[16px] font-semibold text-slate-900">Ask the repository</h2>
          <p className="mt-0.5 text-[13px] text-slate-600">
            Answers grounded in the fetched source files of <span className="font-mono">{snapshot.metadata.fullName}</span>, with file and line citations.
          </p>
        </div>
      </div>

      <div className="p-6 space-y-5 min-h-[280px] max-h-[540px] overflow-y-auto">
        {messages.length === 0 ? (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-[13.5px] text-slate-500">
              <MessageSquareText className="w-4 h-4 text-slate-400" />
              <span>Pick a question or ask anything about the codebase:</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {SUGGESTED_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => ask(q)}
                  className="text-left px-3.5 py-2.5 text-[13px] text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`rounded-xl px-4 py-3 text-[14px] leading-relaxed ${
                msg.role === 'user'
                  ? 'bg-slate-100 text-slate-900 ml-auto max-w-[82%]'
                  : 'bg-white border border-slate-200 text-slate-800 max-w-[92%]'
              }`}
            >
              <p className="whitespace-pre-wrap">{msg.content}</p>
              {msg.citations && msg.citations.length > 0 && (
                <div className="mt-3 pt-2.5 border-t border-slate-100 space-y-1.5">
                  <p className="text-[11.5px] font-medium text-slate-500">Citations</p>
                  {msg.citations.map((cit, idx) => (
                    <div key={`${cit.filePath}-${idx}`} className="flex flex-wrap items-baseline gap-2 text-[12.5px]">
                      <button
                        type="button"
                        onClick={() => onOpenFile(cit.filePath)}
                        className="font-mono text-blue-700 hover:underline cursor-pointer"
                      >
                        {cit.filePath}{cit.lines ? `:${cit.lines}` : ''}
                      </button>
                      <span className="text-slate-600">{cit.note}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))
        )}

        {loading && (
          <div className="flex items-center gap-2 text-[13.5px] text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
            Reading source files and verifying citations...
          </div>
        )}
      </div>

      <div className="px-6 py-4 border-t border-slate-200 bg-slate-50/60">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            ask(question);
          }}
          className="flex items-center gap-2.5"
        >
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            disabled={loading}
            placeholder="Ask how a feature, route, or component works..."
            className="flex-1 min-w-0 px-3.5 py-2 text-[13.5px] rounded-lg border border-slate-200 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={loading || !question.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            Ask
          </button>
        </form>
        {error && <p className="mt-2 text-[12.5px] text-red-700">{error}</p>}
      </div>
    </div>
  );
}
