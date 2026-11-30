import { Injectable } from '@angular/core';

export type AbMode = 'A' | 'B';

export interface EqSettings {
  lowDb: number;
  midDb: number;
  highDb: number;
}

export const MAX_INTERACTIVE_SEC = 300;

@Injectable({ providedIn: 'root' })
export class AudioEngineService {
  private ctx: AudioContext | null = null;
  private bufferA: AudioBuffer | null = null;
  private bufferB: AudioBuffer | null = null;

  private srcA: AudioBufferSourceNode | null = null;
  private srcB: AudioBufferSourceNode | null = null;
  private gainA: GainNode | null = null;
  private gainB: GainNode | null = null;

  private eqLow: BiquadFilterNode | null = null;
  private eqMid: BiquadFilterNode | null = null;
  private eqHigh: BiquadFilterNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private splitter: ChannelSplitterNode | null = null;
  private analyserL: AnalyserNode | null = null;
  private analyserR: AnalyserNode | null = null;

  private playing = false;
  private abMode: AbMode = 'B';
  private startCtxTime = 0;
  private offsetSec = 0;
  private durationSec = 0;

  private mediaStream: MediaStream | null = null;
  private recorderChunks: Float32Array[] = [];
  private micProcessor: ScriptProcessorNode | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.gainA = this.ctx.createGain();
      this.gainB = this.ctx.createGain();
      this.eqLow = this.ctx.createBiquadFilter();
      this.eqLow.type = 'lowshelf';
      this.eqLow.frequency.value = 120;

      this.eqMid = this.ctx.createBiquadFilter();
      this.eqMid.type = 'peaking';
      this.eqMid.frequency.value = 1200;
      this.eqMid.Q.value = 1.0;

      this.eqHigh = this.ctx.createBiquadFilter();
      this.eqHigh.type = 'highshelf';
      this.eqHigh.frequency.value = 6500;

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -12;
      this.compressor.ratio.value = 3;

      this.splitter = this.ctx.createChannelSplitter(2);
      this.analyserL = this.ctx.createAnalyser();
      this.analyserR = this.ctx.createAnalyser();
      this.analyserL.fftSize = 1024;
      this.analyserR.fftSize = 1024;

      this.gainA.connect(this.ctx.destination);
      this.gainB.connect(this.eqLow);
      this.eqLow.connect(this.eqMid);
      this.eqMid.connect(this.eqHigh);
      this.eqHigh.connect(this.compressor);
      this.compressor.connect(this.ctx.destination);
      this.compressor.connect(this.splitter);
      this.splitter.connect(this.analyserL, 0);
      this.splitter.connect(this.analyserR, 1);

      this.applyAbGains(false);
    }
    return this.ctx;
  }

  async decodeFile(arrayBuffer: ArrayBuffer): Promise<{ channels: Float32Array[]; sampleRate: number }> {
    const ctx = this.ensureContext();
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const maxSamples = Math.min(decoded.length, Math.floor(MAX_INTERACTIVE_SEC * decoded.sampleRate));
    const chCount = Math.min(2, decoded.numberOfChannels);
    const channels: Float32Array[] = [];
    for (let c = 0; c < chCount; c++) {
      channels.push(new Float32Array(decoded.getChannelData(c).subarray(0, maxSamples)));
    }
    return { channels, sampleRate: decoded.sampleRate };
  }

  setOriginalAudio(channels: Float32Array[], sampleRate: number): void {
    const ctx = this.ensureContext();
    const buf = this.createAudioBuffer(ctx, channels, sampleRate);
    this.bufferA = buf;
    this.bufferB = buf;
    this.durationSec = buf.duration;
    this.offsetSec = 0;
    this.stopSources();
    this.playing = false;
  }

  setProcessedAudio(channels: Float32Array[], sampleRate: number): void {
    const ctx = this.ensureContext();
    const wasPlaying = this.playing;
    const pos = this.getCurrentTime();
    this.bufferB = this.createAudioBuffer(ctx, channels, sampleRate);
    if (wasPlaying) {
      this.startAt(pos);
    }
  }

  private createAudioBuffer(
    ctx: AudioContext,
    channels: Float32Array[],
    sampleRate: number,
  ): AudioBuffer {
    const chCount = Math.max(1, channels.length);
    const len = channels[0].length;
    const buf = ctx.createBuffer(chCount, len, sampleRate);
    for (let c = 0; c < chCount; c++) {
      buf.copyToChannel(new Float32Array(channels[c]), c);
    }
    return buf;
  }

  async play(fromSec?: number): Promise<void> {
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    const target = fromSec !== undefined ? fromSec : this.offsetSec;
    this.startAt(target >= this.durationSec ? 0 : Math.max(0, target));
  }

  pause(): void {
    if (!this.playing) return;
    this.offsetSec = this.getCurrentTime();
    this.stopSources();
    this.playing = false;
  }

  seek(sec: number): void {
    const clamped = Math.max(0, Math.min(this.durationSec, sec));
    this.offsetSec = clamped;
    if (this.playing) {
      this.startAt(clamped);
    }
  }

  setAbMode(mode: AbMode): void {
    this.abMode = mode;
    this.applyAbGains(true);
  }

  setEq(eq: EqSettings): void {
    this.ensureContext();
    if (this.eqLow) this.eqLow.gain.value = eq.lowDb;
    if (this.eqMid) this.eqMid.gain.value = eq.midDb;
    if (this.eqHigh) this.eqHigh.gain.value = eq.highDb;
  }

  getCurrentTime(): number {
    if (!this.playing || !this.ctx) return this.offsetSec;
    const elapsed = Math.max(0, this.ctx.currentTime - this.startCtxTime);
    return this.durationSec > 0 ? (this.offsetSec + elapsed) % this.durationSec : 0;
  }

  isPlaying(): boolean {
    return this.playing;
  }

  getDuration(): number {
    return this.durationSec;
  }

  getStereoTimeDomain(outL: Float32Array<ArrayBuffer>, outR: Float32Array<ArrayBuffer>): boolean {
    if (!this.analyserL || !this.analyserR || !this.playing) return false;
    this.analyserL.getFloatTimeDomainData(outL);
    this.analyserR.getFloatTimeDomainData(outR);
    return true;
  }

  async startMicCapture(): Promise<void> {
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') await ctx.resume();
    this.recorderChunks = [];
    this.mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    this.micSource = ctx.createMediaStreamSource(this.mediaStream);
    this.micProcessor = ctx.createScriptProcessor(4096, 1, 1);
    this.micProcessor.onaudioprocess = (ev) => {
      const data = ev.inputBuffer.getChannelData(0);
      this.recorderChunks.push(new Float32Array(data));
    };
    this.micSource.connect(this.micProcessor);
    this.micProcessor.connect(ctx.destination);
  }

  stopMicCapture(): { channels: Float32Array[]; sampleRate: number } | null {
    if (!this.ctx || !this.mediaStream) return null;
    this.micProcessor?.disconnect();
    this.micSource?.disconnect();
    this.mediaStream.getTracks().forEach((t) => t.stop());
    this.mediaStream = null;
    this.micProcessor = null;
    this.micSource = null;

    const totalLen = this.recorderChunks.reduce((acc, c) => acc + c.length, 0);
    if (totalLen === 0) return null;
    const maxLen = Math.min(totalLen, Math.floor(MAX_INTERACTIVE_SEC * this.ctx.sampleRate));
    const mono = new Float32Array(maxLen);
    let offset = 0;
    for (const chunk of this.recorderChunks) {
      const slice = chunk.subarray(0, Math.min(chunk.length, maxLen - offset));
      mono.set(slice, offset);
      offset += slice.length;
      if (offset >= maxLen) break;
    }
    this.recorderChunks = [];
    return { channels: [mono, new Float32Array(mono)], sampleRate: this.ctx.sampleRate };
  }

  private startAt(offset: number): void {
    const ctx = this.ensureContext();
    if (!this.bufferA || !this.bufferB || !this.gainA || !this.gainB) return;
    this.stopSources();

    const sA = ctx.createBufferSource();
    const sB = ctx.createBufferSource();
    sA.buffer = this.bufferA;
    sB.buffer = this.bufferB;
    sA.loop = true;
    sB.loop = true;
    sA.connect(this.gainA);
    sB.connect(this.gainB);

    // Arranque sincronizado por reloj de hardware para evitar drift A/B
    const t0 = ctx.currentTime + 0.02;
    this.startCtxTime = t0;
    this.offsetSec = offset;
    this.playing = true;

    sA.onended = () => {
      if (this.srcA === sA && this.playing && this.getCurrentTime() >= this.durationSec - 0.05) {
        this.playing = false;
        this.offsetSec = 0;
      }
    };

    sA.start(t0, offset);
    sB.start(t0, offset);
    this.srcA = sA;
    this.srcB = sB;
    this.applyAbGains(false);
  }

  private applyAbGains(smooth: boolean): void {
    if (!this.ctx || !this.gainA || !this.gainB) return;
    const now = this.ctx.currentTime;
    const targetA = this.abMode === 'A' ? 1 : 0;
    const targetB = this.abMode === 'B' ? 1 : 0;
    this.gainA.gain.cancelScheduledValues(now);
    this.gainB.gain.cancelScheduledValues(now);
    if (smooth) {
      this.gainA.gain.setValueAtTime(this.gainA.gain.value, now);
      this.gainB.gain.setValueAtTime(this.gainB.gain.value, now);
      this.gainA.gain.linearRampToValueAtTime(targetA, now + 0.015);
      this.gainB.gain.linearRampToValueAtTime(targetB, now + 0.015);
    } else {
      this.gainA.gain.setValueAtTime(targetA, now);
      this.gainB.gain.setValueAtTime(targetB, now);
    }
  }

  private stopSources(): void {
    try {
      this.srcA?.stop();
    } catch {}
    try {
      this.srcB?.stop();
    } catch {}
    this.srcA?.disconnect();
    this.srcB?.disconnect();
    this.srcA = null;
    this.srcB = null;
  }
}
