import { SpectralMask, WienerConfig } from '../dsp/types';
import {
  AnalyzedResult,
  ExportWavResult,
  ProcessedResult,
  WorkerRequest,
  WorkerResponse,
} from './dsp-worker.types';

interface PendingJob {
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
}

export class DspWorkerBridge {
  private worker: Worker | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, PendingJob>();

  private ensureWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('./dsp.worker', import.meta.url), { type: 'module' });
      this.worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        const res = event.data;
        const job = this.pending.get(res.id);
        if (!job) return;
        this.pending.delete(res.id);
        if (res.type === 'ERROR') {
          job.reject(new Error(res.error));
        } else {
          job.resolve(res.payload);
        }
      };
      this.worker.onerror = (err) => {
        for (const job of this.pending.values()) {
          job.reject(new Error(err.message || 'DSP Worker error'));
        }
        this.pending.clear();
      };
    }
    return this.worker;
  }

  private send<T>(req: WorkerRequest, transfer: Transferable[] = []): Promise<T> {
    const worker = this.ensureWorker();
    return new Promise<T>((resolve, reject) => {
      this.pending.set(req.id, {
        resolve: (v) => resolve(v as T),
        reject,
      });
      worker.postMessage(req, transfer);
    });
  }

  loadAudio(channels: Float32Array[], sampleRate: number, fftSize = 2048): Promise<AnalyzedResult> {
    const copies = channels.map((ch) => new Float32Array(ch));
    const transfers = copies.map((ch) => ch.buffer);
    return this.send<AnalyzedResult>(
      {
        id: this.nextId++,
        type: 'LOAD_AUDIO',
        payload: { sampleRate, channels: copies, fftSize },
      },
      transfers,
    );
  }

  processAudio(masks: SpectralMask[], wiener: WienerConfig | null, declip: import("../dsp/declipper").DeclipConfig | null = null): Promise<ProcessedResult> {
    return this.send<ProcessedResult>({
      id: this.nextId++,
      type: 'PROCESS_AUDIO',
      payload: { masks, wiener, declip },
    });
  }

  exportWav(useProcessed = true): Promise<ExportWavResult> {
    return this.send<ExportWavResult>({
      id: this.nextId++,
      type: 'EXPORT_WAV',
      payload: { useProcessed },
    });
  }

  terminate(): void {
    this.worker?.terminate();
    this.worker = null;
    this.pending.clear();
  }
}
