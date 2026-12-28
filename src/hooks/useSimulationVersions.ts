import { useCallback, useRef, useState } from 'react';
import type {
  RepoAnalysis,
  RepoSnapshot,
  SimulationMode,
  SimulationResult,
  SimulationVersion,
} from '../../shared/types.ts';

function toVersion(sim: SimulationResult, label: string, instruction?: string): SimulationVersion {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    label,
    instruction,
    html: sim.html,
    summary: sim.summary,
    interactiveHints: sim.interactiveHints,
    generatedAt: sim.generatedAt,
    mode: sim.mode,
    repaired: sim.repaired,
    patchApplied: sim.patchApplied,
    verification: sim.verification,
  };
}

export function useSimulationVersions(sessionRef: React.MutableRefObject<number>) {
  const [versions, setVersions] = useState<SimulationVersion[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [refining, setRefining] = useState(false);
  const [refineError, setRefineError] = useState<string | null>(null);
  const refineAbortRef = useRef<AbortController | null>(null);

  const activeVersion = versions[activeIndex] ?? null;

  const simulation: SimulationResult | null = activeVersion
    ? {
        html: activeVersion.html,
        summary: activeVersion.summary,
        interactiveHints: activeVersion.interactiveHints,
        generatedAt: activeVersion.generatedAt,
        mode: activeVersion.mode,
        repaired: activeVersion.repaired,
        patchApplied: activeVersion.patchApplied,
        verification: activeVersion.verification,
      }
    : null;

  const resetVersions = useCallback(() => {
    refineAbortRef.current?.abort();
    setVersions([]);
    setActiveIndex(0);
    setRefining(false);
    setRefineError(null);
  }, []);

  const seedInitialVersion = useCallback((sim: SimulationResult, label = 'Initial build') => {
    const first = toVersion(sim, label);
    setVersions([first]);
    setActiveIndex(0);
    setRefineError(null);
    return [first];
  }, []);

  const loadVersions = useCallback((savedVersions: SimulationVersion[] | undefined, fallbackSim: SimulationResult) => {
    if (savedVersions && savedVersions.length > 0) {
      setVersions(savedVersions);
      setActiveIndex(savedVersions.length - 1);
    } else {
      setVersions([toVersion(fallbackSim, 'Initial build')]);
      setActiveIndex(0);
    }
    setRefineError(null);
  }, []);

  const selectVersion = useCallback((index: number) => {
    setActiveIndex((prev) => {
      if (index >= 0 && index < versions.length) return index;
      return prev;
    });
  }, [versions.length]);

  const undo = useCallback(() => {
    setActiveIndex((prev) => (prev > 0 ? prev - 1 : prev));
  }, []);

  const redo = useCallback(() => {
    setActiveIndex((prev) => (prev < versions.length - 1 ? prev + 1 : prev));
  }, [versions.length]);

  const abortRefine = useCallback(() => {
    refineAbortRef.current?.abort();
    setRefining(false);
  }, []);

  // Returns true on success so PreviewPane clears the input ONLY after success (2.2)
  const refine = useCallback(
    async (
      instruction: string,
      snapshot: RepoSnapshot,
      analysis: RepoAnalysis,
      sessionId: string | null,
      mode: SimulationMode,
      onSaved: (nextSim: SimulationResult, nextVersions: SimulationVersion[]) => void
    ): Promise<boolean> => {
      if (!activeVersion || refining) return false;
      setRefining(true);
      setRefineError(null);
      const session = sessionRef.current;
      const controller = new AbortController();
      refineAbortRef.current = controller;

      try {
        const res = await fetch('/api/repo/refine', {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId,
            mode,
            currentHtml: activeVersion.html,
            instruction,
            snapshot,
            analysis,
          }),
        });
        const data = (await res.json()) as SimulationResult & { error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Unable to update simulation.');
        }
        if (session !== sessionRef.current) return false;

        const base = versions.slice(0, activeIndex + 1);
        const label = data.patchApplied ? `Patch v${base.length + 1}` : `v${base.length + 1}`;
        const created = toVersion(data, label, instruction);
        const nextVersions = [...base, created];
        setVersions(nextVersions);
        setActiveIndex(nextVersions.length - 1);
        onSaved(data, nextVersions);
        return true;
      } catch (err) {
        if (session !== sessionRef.current) return false;
        setRefineError(err instanceof Error ? err.message : 'Failed to refine simulation.');
        return false;
      } finally {
        if (session === sessionRef.current) setRefining(false);
      }
    },
    [activeVersion, activeIndex, refining, sessionRef, versions]
  );

  return {
    versions,
    activeIndex,
    simulation,
    refining,
    refineError,
    canUndo: activeIndex > 0,
    canRedo: activeIndex < versions.length - 1,
    resetVersions,
    seedInitialVersion,
    loadVersions,
    selectVersion,
    undo,
    redo,
    refine,
    abortRefine,
    setRefineError,
  };
}
