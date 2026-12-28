import { useCallback, useRef, useState } from 'react';
import type {
  RepoAnalysis,
  RepoSnapshot,
  ResearchResult,
  ResearchStreamEvent,
} from '../../shared/types.ts';
import { readPostSse } from '../lib/sse.ts';

export function useRepoResearch(sessionRef: React.MutableRefObject<number>) {
  const [research, setResearch] = useState<ResearchResult | null>(null);
  const [researchLoading, setResearchLoading] = useState(false);
  const [researchStatus, setResearchStatus] = useState<string | null>(null);
  const [researchError, setResearchError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const resetResearch = useCallback(() => {
    abortRef.current?.abort();
    setResearch(null);
    setResearchLoading(false);
    setResearchStatus(null);
    setResearchError(null);
  }, []);

  const abortResearch = useCallback(() => {
    abortRef.current?.abort();
    setResearchLoading(false);
    setResearchStatus(null);
  }, []);

  const runResearch = useCallback(
    async (
      snapshot: RepoSnapshot,
      analysis: RepoAnalysis,
      sessionId: string | null,
      focusQuery: string | undefined,
      onComplete: (nextResearch: ResearchResult) => void
    ) => {
      if (researchLoading) return;
      setResearchLoading(true);
      setResearchError(null);
      const session = sessionRef.current;
      const controller = new AbortController();
      abortRef.current = controller;
      setResearchStatus('Searching the web for repository documentation, feedback, and alternatives...');

      try {
        await readPostSse<ResearchStreamEvent>(
          '/api/repo/research',
          {
            sessionId,
            focusQuery,
            snapshot,
            analysis,
          },
          (event) => {
            if (session !== sessionRef.current) return;
            if (event.type === 'status' && event.message) {
              setResearchStatus(event.message);
            } else if (event.type === 'result' && event.research) {
              setResearch(event.research);
              onComplete(event.research);
            } else if (event.type === 'error') {
              throw new Error(event.error || 'Web research failed.');
            }
          },
          controller.signal
        );
      } catch (err) {
        if (session !== sessionRef.current) return;
        setResearchError(err instanceof Error ? err.message : 'Unable to complete web research.');
      } finally {
        if (session === sessionRef.current) {
          setResearchLoading(false);
          setResearchStatus(null);
        }
      }
    },
    [researchLoading, sessionRef]
  );

  return {
    research,
    researchLoading,
    researchStatus,
    researchError,
    setResearch,
    resetResearch,
    abortResearch,
    runResearch,
    setResearchError,
  };
}
