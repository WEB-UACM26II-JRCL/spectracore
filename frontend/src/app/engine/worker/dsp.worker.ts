/// <reference lib="webworker" />
import { analyzeAudioSpectrum } from '../dsp/auto-analyzer';

import { applyDeclipper, detectSaturation } from '../dsp/declipper';
import { measureLufs } from '../dsp/lufs';
import { processSpectrum } from '../dsp/spectral-processor';
import { computeIstft, computeSpectrogramDb, computeStft } from '../dsp/stft';
import { StftData } from '../dsp/types';
import { encodeWavPcm16 } from '../dsp/wav-codec';
import { WorkerRequest, WorkerResponse } from './dsp-worker.types';

let cachedSampleRate = 48000;
let cachedOriginal: Float32Array[] = [];
let cachedProcessed: Float32Array[] = [];
let cachedStft: StftData[] = [];

function averageSpectrogramDb(stftList: StftData[]): Float32Array {
  if (stftList.length === 1) return computeSpectrogramDb(stftList[0]);
  const s0 = computeSpectrogramDb(stftList[0]);
  const s1 = computeSpectrogramDb(stftList[1]);
  const out = new Float32Array(s0.length);
  for (let i = 0; i < s0.length; i++) out[i] = 0.5 * (s0[i] + s1[i]);
  return out;
}

addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  const t0 = performance.now();

  try {
    if (req.type === 'LOAD_AUDIO') {
      const { sampleRate, channels, fftSize = 2048 } = req.payload;
      cachedSampleRate = sampleRate;
      cachedOriginal = channels;
      cachedProcessed = channels.map((ch) => new Float32Array(ch));
      cachedStft = channels.map((ch) => computeStft(ch, sampleRate, fftSize, fftSize >> 2));

      const spectrogramDb = averageSpectrogramDb(cachedStft);
      const lufsOriginal = measureLufs(cachedOriginal, sampleRate);
      const saturationOriginal = detectSaturation(cachedOriginal);
      const auto = analyzeAudioSpectrum(cachedStft[0]);

      const res: WorkerResponse = {
        id: req.id,
        type: 'LOAD_AUDIO_OK',
        payload: {
          numFrames: cachedStft[0].numFrames,
          numBins: cachedStft[0].numBins,
          sampleRate,
          durationSec: cachedOriginal[0].length / sampleRate,
          spectrogramDb,
          lufsOriginal,
          saturationOriginal,
          detectedMasks: auto.detectedMasks,
          suggestedWiener: auto.suggestedWiener,
          elapsedMs: performance.now() - t0,
        },
      };
      postMessage(res, [spectrogramDb.buffer, lufsOriginal.momentary.buffer, lufsOriginal.shortTerm.buffer]);
      return;
    }

    if (req.type === 'PROCESS_AUDIO') {
      if (cachedStft.length === 0) throw new Error('No audio loaded');
      const { masks, wiener, declip } = req.payload;
      const editedStft = cachedStft.map((s) => processSpectrum(s, masks, wiener));
      let rebuilt = editedStft.map((s) => computeIstft(s));
      if (declip?.enabled) {
        rebuilt = applyDeclipper(rebuilt, declip);
      }
      cachedProcessed = rebuilt.map((ch) => new Float32Array(ch));

      const spectrogramDb = averageSpectrogramDb(editedStft);
      const lufsProcessed = measureLufs(rebuilt, cachedSampleRate);
      const saturationProcessed = detectSaturation(rebuilt);

      const res: WorkerResponse = {
        id: req.id,
        type: 'PROCESS_AUDIO_OK',
        payload: {
          numFrames: editedStft[0].numFrames,
          numBins: editedStft[0].numBins,
          spectrogramDb,
          processedChannels: rebuilt,
          lufsProcessed,
          saturationProcessed,
          elapsedMs: performance.now() - t0,
        },
      };
      postMessage(res, [
        spectrogramDb.buffer,
        lufsProcessed.momentary.buffer,
        lufsProcessed.shortTerm.buffer,
        ...rebuilt.map((ch) => ch.buffer),
      ]);
      return;
    }

    if (req.type === 'EXPORT_WAV') {
      const src = req.payload.useProcessed && cachedProcessed.length > 0 ? cachedProcessed : cachedOriginal;
      const wavBuffer = encodeWavPcm16(src, cachedSampleRate);
      const res: WorkerResponse = {
        id: req.id,
        type: 'EXPORT_WAV_OK',
        payload: { wavBuffer, elapsedMs: performance.now() - t0 },
      };
      postMessage(res, [wavBuffer]);
    }
  } catch (err) {
    postMessage({ id: req.id, type: 'ERROR', error: err instanceof Error ? err.message : String(err) });
  }
});
