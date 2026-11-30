import { Injectable, inject, signal } from '@angular/core';
import { AbMode, AudioEngineService, EqSettings } from '../../engine/audio/audio-engine.service';
import { detectSaturation, SaturationStats } from '../../engine/dsp/declipper';
import {
  applyManualFx,
  DEFAULT_MANUAL_FX,
  ManualFxConfig,
  PresetName,
  RegionEdit,
  renderEqOffline,
  sliceChannels,
} from '../../engine/dsp/manual-fx';
import { encodeWavPcm16 } from '../../engine/dsp/wav-codec';
import { ApiService } from '../services/api.service';

export type StemKey = 'vocals' | 'drums' | 'bass' | 'other';

@Injectable({ providedIn: 'root' })
export class StudioStore {
  readonly audio = inject(AudioEngineService);
  readonly api = inject(ApiService);

  readonly projectName = signal('Sin archivo');
  readonly exportFilename = signal('audio-restaurado');
  readonly originalChannels = signal<Float32Array[] | null>(null);
  readonly processedChannels = signal<Float32Array[] | null>(null);

  readonly sampleRate = signal(48000);
  readonly durationSec = signal(0);
  readonly numFrames = signal(0);

  readonly fx = signal<ManualFxConfig>({ ...DEFAULT_MANUAL_FX });
  readonly activePreset = signal<PresetName | null>(null);
  readonly selection = signal<{ startSec: number; endSec: number } | null>(null);
  readonly regionEdits = signal<RegionEdit[]>([]);
  readonly isTrimmed = signal(false);

  readonly saturationOriginal = signal<SaturationStats>({
    clippedSamples: 0, clippedPercent: 0, peakDb: -120, isSaturated: false,
  });
  readonly saturationProcessed = signal<SaturationStats>({
    clippedSamples: 0, clippedPercent: 0, peakDb: -120, isSaturated: false,
  });

  readonly abMode = signal<AbMode>('B');
  readonly eq = signal<EqSettings>({ lowDb: 0, midDb: 0, highDb: 0 });
  readonly status = signal('Listo. Carga un audio de hasta 5 minutos.');

  readonly aiSeparating = signal(false);
  readonly stemsReady = signal(false);
  readonly stemGains = signal<Record<StemKey, number>>({
    vocals: 1, drums: 1, bass: 1, other: 1,
  });

  private fullOriginalBackup: Float32Array[] | null = null;
  private fullStemsBackup: Partial<Record<StemKey, Float32Array[]>> = {};
  private stemBuffers: Partial<Record<StemKey, Float32Array[]>> = {};

  async loadAudioFile(file: File): Promise<void> {
    this.status.set(`Cargando ${file.name}...`);
    try {
      const { channels, sampleRate } = await this.audio.decodeFile(await file.arrayBuffer());
      this.projectName.set(file.name);
      this.exportFilename.set(file.name.replace(/\.[^.]+$/, '') + '-editado');
      this.fullOriginalBackup = channels;
      this.fullStemsBackup = {};
      this.stemBuffers = {};
      this.stemsReady.set(false);
      this.isTrimmed.set(false);
      this.selection.set(null);
      this.regionEdits.set([]);
      this.activePreset.set(null);
      this.fx.set({ ...DEFAULT_MANUAL_FX });
      this.eq.set({ lowDb: 0, midDb: 0, highDb: 0 });
      this.audio.setEq(this.eq());
      this.stemGains.set({ vocals: 1, drums: 1, bass: 1, other: 1 });
      this.ingestChannels(channels, sampleRate);
    } catch (e) {
      this.status.set(`Error: ${e instanceof Error ? e.message : e}`);
    }
  }

  private ingestChannels(channels: Float32Array[], sampleRate: number): void {
    this.originalChannels.set(channels);
    this.audio.setOriginalAudio(channels, sampleRate);
    this.sampleRate.set(sampleRate);
    const dur = channels[0].length / sampleRate;
    this.durationSec.set(dur);
    this.numFrames.set(Math.max(1, Math.floor(channels[0].length / 512)));

    const sat = detectSaturation(channels);
    this.saturationOriginal.set(sat);
    this.applyProcessing();
    this.status.set(
      sat.isSaturated
        ? `Cargado (${dur.toFixed(1)}s) · Saturación detectada (${sat.clippedPercent}%). Arrastra en la onda para seleccionar.`
        : `Cargado (${dur.toFixed(1)}s) · Arrastra en la onda para seleccionar o separa con IA.`,
    );
  }

  updateFx(patch: Partial<ManualFxConfig>, applyAudio = true): void {
    this.activePreset.set(null);
    this.fx.update((cur) => ({ ...cur, ...patch }));
    if (applyAudio) this.applyProcessing();
  }

  applyPreset(preset: PresetName): void {
    this.abMode.set('B');
    this.audio.setAbMode('B');
    this.activePreset.set(preset);
    if (preset === 'clear-voice') {
      this.eq.set({ lowDb: -4, midDb: 3.5, highDb: 2 });
      this.fx.set({ declipStrength: 0.25, gateAmount: 0.35, levelerAmount: 0.45, masterGainDb: 0.5 });
      this.status.set('Preset "Voz Clara" aplicado.');
    } else if (preset === 'de-harsh') {
      this.eq.set({ lowDb: 0.5, midDb: -1.5, highDb: -5.5 });
      this.fx.set({ declipStrength: 0.55, gateAmount: 0, levelerAmount: 0.25, masterGainDb: -1 });
      this.status.set('Preset "Quitar Chillido" aplicado.');
    } else if (preset === 'warm-bass') {
      this.eq.set({ lowDb: 5.5, midDb: -0.5, highDb: 0.5 });
      this.fx.set({ declipStrength: 0.15, gateAmount: 0, levelerAmount: 0.4, masterGainDb: -1 });
      this.status.set('Preset "Más Cuerpo" aplicado.');
    } else if (preset === 'leveler') {
      this.eq.set({ lowDb: 0, midDb: 0.5, highDb: 0.5 });
      this.fx.set({ declipStrength: 0.3, gateAmount: 0.15, levelerAmount: 0.8, masterGainDb: 0 });
      this.status.set('Preset "Nivelar Volumen" aplicado.');
    }
    this.audio.setEq(this.eq());
    this.applyProcessing();
  }

  autoFixSaturation(): void {
    this.abMode.set('B');
    this.audio.setAbMode('B');
    this.activePreset.set(null);
    const orig = this.saturationOriginal();
    const strength = orig.clippedPercent > 1.0 ? 0.9 : 0.65;
    this.fx.update((cur) => ({ ...cur, declipStrength: strength, masterGainDb: -2.5 }));
    this.applyProcessing();
    this.status.set('Saturación corregida automáticamente sobre tu mezcla actual.');
  }

  addRegionEdit(mode: 'mute' | 'attenuate'): void {
    const sel = this.selection();
    if (!sel || sel.endSec - sel.startSec < 0.05) return;
    this.abMode.set('B');
    this.audio.setAbMode('B');
    this.regionEdits.update((list) => [
      ...list,
      { id: 'reg-' + Date.now(), startSec: sel.startSec, endSec: sel.endSec, mode },
    ]);
    this.selection.set(null);
    this.applyProcessing();
    this.status.set(mode === 'mute' ? 'Tramo silenciado.' : 'Volumen bajado (-12 dB) en el tramo seleccionado.');
  }

  undoLastRegionEdit(): void {
    this.regionEdits.update((list) => list.slice(0, -1));
    this.applyProcessing();
    this.status.set('Última edición de tramo deshecha.');
  }

  trimToSelection(): void {
    const sel = this.selection();
    const orig = this.originalChannels();
    if (!sel || !orig || sel.endSec - sel.startSec < 0.3) return;
    const sr = this.sampleRate();

    const slicedOrig = sliceChannels(orig, sr, sel.startSec, sel.endSec);
    if (this.stemsReady()) {
      const keys: StemKey[] = ['vocals', 'drums', 'bass', 'other'];
      for (const k of keys) {
        if (this.stemBuffers[k]) {
          this.stemBuffers[k] = sliceChannels(this.stemBuffers[k]!, sr, sel.startSec, sel.endSec);
        }
      }
    }

    // Ajustar regiones existentes al nuevo rango recortado
    const newDur = slicedOrig[0].length / sr;
    this.regionEdits.update((list) =>
      list
        .map((r) => ({
          ...r,
          startSec: Math.max(0, r.startSec - sel.startSec),
          endSec: Math.min(newDur, r.endSec - sel.startSec),
        }))
        .filter((r) => r.endSec - r.startSec > 0.05),
    );

    this.isTrimmed.set(true);
    this.selection.set(null);
    this.audio.pause();
    this.audio.seek(0);
    this.ingestChannels(slicedOrig, sr);
    this.status.set(`Audio recortado a ${newDur.toFixed(1)}s.`);
  }

  restoreFullLength(): void {
    if (!this.fullOriginalBackup) return;
    const sr = this.sampleRate();
    if (this.stemsReady() && this.fullStemsBackup.vocals) {
      const sameLen = this.fullStemsBackup.vocals[0].length === this.fullOriginalBackup[0].length;
      if (sameLen) {
        this.stemBuffers = { ...this.fullStemsBackup };
      } else {
        this.stemsReady.set(false);
        this.stemBuffers = {};
      }
    }
    this.isTrimmed.set(false);
    this.selection.set(null);
    this.regionEdits.set([]);
    this.audio.pause();
    this.audio.seek(0);
    this.ingestChannels(this.fullOriginalBackup, sr);
    this.status.set('Duración completa restaurada.');
  }

  resetRestoration(): void {
    this.activePreset.set(null);
    this.selection.set(null);
    this.regionEdits.set([]);
    this.fx.set({ ...DEFAULT_MANUAL_FX });
    this.eq.set({ lowDb: 0, midDb: 0, highDb: 0 });
    this.audio.setEq(this.eq());
    this.applyProcessing();
    this.status.set('Ajustes manuales reiniciados (tus pistas separadas se mantienen).');
  }

  async separateWithAi(): Promise<void> {
    const orig = this.originalChannels();
    if (!orig || this.aiSeparating()) return;
    this.aiSeparating.set(true);
    this.abMode.set('B');
    this.audio.setAbMode('B');
    this.status.set('Separando con IA Demucs (audios largos de 3-5 min pueden tardar 1-3 min)...');
    try {
      const wavBuf = encodeWavPcm16(orig, this.sampleRate());
      const res = await this.api.separateAudio(wavBuf);
      const keys: StemKey[] = ['vocals', 'drums', 'bass', 'other'];
      for (const k of keys) {
        if (res.stems[k]) {
          const buf = await this.api.fetchStemBuffer(res.stems[k]);
          const decoded = await this.audio.decodeFile(buf);
          this.stemBuffers[k] = decoded.channels;
          if (!this.isTrimmed()) this.fullStemsBackup[k] = decoded.channels;
        }
      }
      this.stemGains.set({ vocals: 1, drums: 1, bass: 1, other: 1 });
      this.stemsReady.set(true);
      this.applyProcessing();
      this.status.set('¡Audio separado con IA! Usa Solo, Silenciar o selecciona tramos en la onda.');
    } catch (e) {
      this.status.set(`Error IA: ${e instanceof Error ? e.message : e}`);
    } finally {
      this.aiSeparating.set(false);
    }
  }

  getStemChannels(stem: StemKey): Float32Array[] | null {
    return this.stemBuffers[stem] ?? null;
  }

  setStemGain(stem: StemKey, value: number, applyAudio = true): void {
    this.stemGains.update((g) => ({ ...g, [stem]: value }));
    if (applyAudio) this.applyProcessing();
  }

  applyStemPreset(preset: 'vocals' | 'music' | 'all'): void {
    if (preset === 'vocals') this.stemGains.set({ vocals: 1, drums: 0, bass: 0, other: 0 });
    else if (preset === 'music') this.stemGains.set({ vocals: 0, drums: 1, bass: 1, other: 1 });
    else this.stemGains.set({ vocals: 1, drums: 1, bass: 1, other: 1 });
    this.applyProcessing();
  }

  async exportMp3Blob(useProcessed = true): Promise<Blob> {
    const src = useProcessed && this.processedChannels() ? this.processedChannels()! : this.originalChannels();
    if (!src) throw new Error('No hay audio cargado');
    const finalChannels = useProcessed
      ? await renderEqOffline(src, this.sampleRate(), this.eq())
      : src;
    const wavBuf = encodeWavPcm16(finalChannels, this.sampleRate());
    return this.api.exportMp3(wavBuf);
  }

  private buildStemMix(): Float32Array[] | null {
    const keys: StemKey[] = ['vocals', 'drums', 'bass', 'other'];
    const ref = this.stemBuffers.vocals ?? this.stemBuffers.other;
    if (!ref) return null;
    const chCount = ref.length;
    const len = ref[0].length;
    const gains = this.stemGains();
    const out = Array.from({ length: chCount }, () => new Float32Array(len));

    for (const k of keys) {
      const buf = this.stemBuffers[k];
      const g = gains[k];
      if (!buf || g <= 0.001) continue;
      for (let c = 0; c < chCount; c++) {
        const src = buf[Math.min(c, buf.length - 1)];
        const dst = out[c];
        const n = Math.min(len, src.length);
        for (let i = 0; i < n; i++) dst[i] += src[i] * g;
      }
    }
    return out;
  }

  private applyProcessing(): void {
    const base = this.stemsReady() ? this.buildStemMix() : this.originalChannels();
    if (!base) return;
    const out = applyManualFx(base, this.sampleRate(), this.fx(), this.regionEdits());
    this.processedChannels.set(out);
    this.audio.setProcessedAudio(out, this.sampleRate());
    this.saturationProcessed.set(detectSaturation(out));
  }
}
