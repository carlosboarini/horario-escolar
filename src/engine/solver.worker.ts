import { createTimetableSolverSession } from './solver';
import type { GenerationOptions, GenerationResult, SolverProgress, TimetableData } from '../types/timetable';

export type SolverWorkerRequest =
  | {
      type: 'start';
      runId: number;
      data: TimetableData;
      options: GenerationOptions;
    }
  | {
      type: 'stop';
      runId: number;
    };

export type SolverWorkerResponse =
  | {
      type: 'progress';
      runId: number;
      progress: SolverProgress;
    }
  | {
      type: 'done';
      runId: number;
      result: GenerationResult;
    }
  | {
      type: 'error';
      runId: number;
      message: string;
    };

interface WorkerGlobalScopeLike {
  postMessage: (message: SolverWorkerResponse) => void;
  addEventListener: (
    type: 'message',
    listener: (event: MessageEvent<SolverWorkerRequest>) => void,
  ) => void;
}

const workerScope = globalThis as unknown as WorkerGlobalScopeLike;

let activeRunId = 0;
let stopRequested = false;

function yieldTick(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

async function runSolver(runId: number, data: TimetableData, options: GenerationOptions) {
  try {
    const session = createTimetableSolverSession(data, options);
    let lastReportTime = 0;
    let lastBestUnplaced = Infinity;
    let lastBestGaps = Infinity;

    while (activeRunId === runId && !stopRequested) {
      const chunkStart = Date.now();
      let stepDone = false;

      // Batch quick attempts for up to ~40ms before yielding to process stop messages
      while (activeRunId === runId && !stopRequested) {
        const step = session.runFeasibilityAttempt();
        stepDone = step.done;
        const now = Date.now();
        const gapsVal = step.bestGaps ?? Infinity;

        if (
          step.bestUnplaced < lastBestUnplaced ||
          gapsVal < lastBestGaps ||
          now - lastReportTime >= 110 ||
          stepDone
        ) {
          lastBestUnplaced = step.bestUnplaced;
          lastBestGaps = gapsVal;
          lastReportTime = now;
          workerScope.postMessage({
            type: 'progress',
            runId,
            progress: session.getProgress(),
          });
        }

        if (stepDone) break;
        if (now - chunkStart >= 40) break;
      }

      if (stepDone) break;
      await yieldTick();
    }

    if (activeRunId !== runId) return;

    workerScope.postMessage({
      type: 'progress',
      runId,
      progress: session.getProgress('optimizing'),
    });
    await yieldTick();

    if (activeRunId !== runId) return;

    const stoppedEarly =
      stopRequested &&
      (session.getBestUnplaced() > 0 ||
        (options.untilZeroGaps !== false && (session.getBestGaps() ?? 1) > 0));
    const result = session.finalize(stoppedEarly);

    if (activeRunId !== runId) return;

    workerScope.postMessage({
      type: 'done',
      runId,
      result,
    });
  } catch (err) {
    if (activeRunId !== runId) return;
    workerScope.postMessage({
      type: 'error',
      runId,
      message: err instanceof Error ? err.message : 'Erro interno ao gerar o horário.',
    });
  }
}

workerScope.addEventListener('message', (event: MessageEvent<SolverWorkerRequest>) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === 'stop') {
    if (msg.runId === activeRunId) {
      stopRequested = true;
    }
    return;
  }

  if (msg.type === 'start') {
    activeRunId = msg.runId;
    stopRequested = false;
    void runSolver(msg.runId, msg.data, msg.options);
  }
});
