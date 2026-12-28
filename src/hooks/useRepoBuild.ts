import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BuildStreamEvent,
  RepoAnalysis,
  RepoSnapshot,
  SimulationMode,
  SimulationResult,
} from '../../shared/types.ts';
import { readPostSse } from '../lib/sse.ts';

export type BuildStage = 'fetching' | 'analyzing' | 'generating' | 'verifying' | 'repairing' | null;

interface UseRepoBuildOptions {
  onStartSession: () => void;
  onBuildComplete: (
    snapshot: RepoSnapshot,
    analysis: RepoAnalysis,
    simulation: SimulationResult,
    sessionId: string | null,
    mode: SimulationMode
  ) => void;
  onSnapshotReady: (snapshot: RepoSnapshot, sessionId: string | null) => void;
  onAnalysisReady: (analysis: RepoAnalysis, sessionId: string | null) => void;
  onSimulationReady: (simulation: SimulationResult) => void;
  onResetState: () => void;
}

export function useRepoBuild(options: UseRepoBuildOptions) {
  const [building, setBuilding] = useState(false);
  const [buildStage, setBuildStage] = useState<BuildStage>(null);
  const [buildMessage, setBuildMessage] = useState('');
  const [buildError, setBuildError] = useState<string | null>(null);
  const [simulationError, setSimulationError] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [streamedChars, setStreamedChars] = useState(0);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!building) return;
    const startedAt = Date.now();
    setElapsedSec(0);
    const id = window.setInterval(() => {
      setElapsedSec((Date.now() - startedAt) / 1000);
    }, 200);
    return () => window.clearInterval(id);
  }, [building]);

  const cancelBuild = useCallback(() => {
    abortRef.current?.abort();
    setBuilding(false);
    setBuildStage(null);
  }, []);

  const clearErrors = useCallback(() => {
    setBuildError(null);
    setSimulationError(null);
  }, []);

  const runBuild = useCallback(
    async (rawUrl: string, mode: SimulationMode) => {
      const url = rawUrl.trim();
      if (!url) {
        setBuildError('Paste a public GitHub repository URL to begin.');
        return false;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      options.onStartSession();
      options.onResetState();

      setBuilding(true);
      setBuildStage('fetching');
      setBuildMessage('Scanning entry points and import graph...');
      setBuildError(null);
      setSimulationError(null);
      setStreamedChars(0);

      let latestSnapshot: RepoSnapshot | null = null;
      let latestAnalysis: RepoAnalysis | null = null;
      let latestSimulation: SimulationResult | null = null;
      let latestSessionId: string | null = null;

      try {
        await readPostSse<BuildStreamEvent>(
          '/api/repo/build',
          { repoUrl: url, mode },
          (event) => {
            if (event.sessionId) latestSessionId = event.sessionId;
            if (event.type === 'status') {
              if (event.stage) setBuildStage(event.stage);
              if (event.message) setBuildMessage(event.message);
            } else if (event.type === 'progress' && typeof event.charsGenerated === 'number') {
              setStreamedChars(event.charsGenerated);
            } else if (event.type === 'snapshot' && event.snapshot) {
              latestSnapshot = event.snapshot;
              options.onSnapshotReady(event.snapshot, event.sessionId ?? latestSessionId);
            } else if (event.type === 'analysis' && event.analysis) {
              latestAnalysis = event.analysis;
              options.onAnalysisReady(event.analysis, event.sessionId ?? latestSessionId);
            } else if (event.type === 'simulation' && event.simulation) {
              latestSimulation = event.simulation;
              options.onSimulationReady(event.simulation);
            } else if (event.type === 'simulation_error') {
              // Phase 2.4: keep snapshot & analysis so user can retry only the simulation
              setSimulationError(event.error || 'Simulation failed. Your analysis was preserved.');
            } else if (event.type === 'error') {
              throw new Error(event.error || 'Failed to build repository simulation.');
            }
          },
          controller.signal
        );

        if (latestSnapshot && latestAnalysis && latestSimulation) {
          options.onBuildComplete(latestSnapshot, latestAnalysis, latestSimulation, latestSessionId, mode);
        }
        setBuildStage(null);
        return true;
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return false;
        setBuildError(err instanceof Error ? err.message : 'Something went wrong while analyzing the repository.');
        return false;
      } finally {
        if (abortRef.current === controller) setBuilding(false);
      }
    },
    [options]
  );

  const retrySimulation = useCallback(
    async (
      snapshot: RepoSnapshot,
      analysis: RepoAnalysis,
      sessionId: string | null,
      mode: SimulationMode
    ) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setBuilding(true);
      setBuildStage('generating');
      setBuildMessage(`Retrying interactive simulation (${mode === 'deep' ? 'Deep' : 'Fast'} mode)...`);
      setSimulationError(null);
      setStreamedChars(0);

      let latestSimulation: SimulationResult | null = null;
      let latestSessionId = sessionId;

      try {
        await readPostSse<BuildStreamEvent>(
          '/api/repo/retry-simulation',
          {
            sessionId,
            mode,
            // Only needed if the server session expired after restart
            ...(sessionId ? {} : { snapshot, analysis }),
          },
          (event) => {
            if (event.sessionId) latestSessionId = event.sessionId;
            if (event.type === 'status') {
              if (event.stage) setBuildStage(event.stage);
              if (event.message) setBuildMessage(event.message);
            } else if (event.type === 'progress' && typeof event.charsGenerated === 'number') {
              setStreamedChars(event.charsGenerated);
            } else if (event.type === 'simulation' && event.simulation) {
              latestSimulation = event.simulation;
              options.onSimulationReady(event.simulation);
            } else if (event.type === 'simulation_error' || event.type === 'error') {
              setSimulationError(event.error || 'Simulation retry failed.');
            }
          },
          controller.signal
        );

        if (latestSimulation) {
          options.onBuildComplete(snapshot, analysis, latestSimulation, latestSessionId, mode);
        }
        setBuildStage(null);
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        setSimulationError(err instanceof Error ? err.message : 'Unable to retry simulation.');
      } finally {
        if (abortRef.current === controller) setBuilding(false);
      }
    },
    [options]
  );

  return {
    building,
    buildStage,
    buildMessage,
    buildError,
    simulationError,
    elapsedSec,
    streamedChars,
    runBuild,
    retrySimulation,
    cancelBuild,
    clearErrors,
    setBuildError,
  };
}
