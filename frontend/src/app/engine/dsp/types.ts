export interface SpectralMask {
  id: string;
  label: string;
  tStart: number;
  tEnd: number;
  fLowHz: number;
  fHighHz: number;
  gainDb: number;
  featherBins: number;
  enabled: boolean;
}

export interface WienerConfig {
  enabled: boolean;
  alpha: number;
  beta: number;
  noiseStartSec: number;
  noiseEndSec: number;
  smoothing: number;
}

export interface StftData {
  fftSize: number;
  hopSize: number;
  pad: number;
  sampleRate: number;
  numFrames: number;
  numBins: number;
  originalLength: number;
  real: Float32Array;
  imag: Float32Array;
}

export interface LufsResult {
  momentary: Float32Array;
  shortTerm: Float32Array;
  integrated: number;
  truePeakDb: number;
}

export interface DecodedWav {
  sampleRate: number;
  channels: Float32Array[];
}
