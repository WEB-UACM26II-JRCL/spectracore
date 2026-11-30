import { DeclipConfig, SaturationStats } from '../dsp/declipper';
import { LufsResult, SpectralMask, WienerConfig } from '../dsp/types';

export interface LoadAudioPayload {
  sampleRate: number;
  channels: Float32Array[];
  fftSize?: number;
}

export interface ProcessAudioPayload {
  masks: SpectralMask[];
  wiener: WienerConfig | null;
  declip: DeclipConfig | null;
}

export type WorkerRequest =
  | { id: number; type: 'LOAD_AUDIO'; payload: LoadAudioPayload }
  | { id: number; type: 'PROCESS_AUDIO'; payload: ProcessAudioPayload }
  | { id: number; type: 'EXPORT_WAV'; payload: { useProcessed: boolean } };

export interface AnalyzedResult {
  numFrames: number;
  numBins: number;
  sampleRate: number;
  durationSec: number;
  spectrogramDb: Float32Array;
  lufsOriginal: LufsResult;
  saturationOriginal: SaturationStats;
  detectedMasks: SpectralMask[];
  suggestedWiener: WienerConfig;
  elapsedMs: number;
}

export interface ProcessedResult {
  numFrames: number;
  numBins: number;
  spectrogramDb: Float32Array;
  processedChannels: Float32Array[];
  lufsProcessed: LufsResult;
  saturationProcessed: SaturationStats;
  elapsedMs: number;
}

export interface ExportWavResult {
  wavBuffer: ArrayBuffer;
  elapsedMs: number;
}

export type WorkerResponse =
  | { id: number; type: 'LOAD_AUDIO_OK'; payload: AnalyzedResult }
  | { id: number; type: 'PROCESS_AUDIO_OK'; payload: ProcessedResult }
  | { id: number; type: 'EXPORT_WAV_OK'; payload: ExportWavResult }
  | { id: number; type: 'ERROR'; error: string };
