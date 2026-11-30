import { AfterViewInit, Component, ElementRef, OnDestroy, QueryList, ViewChild, ViewChildren, inject, signal } from '@angular/core';
import { StudioStore, StemKey } from '../../core/state/studio.store';
import { drawWaveform, WaveformOverlay } from '../../engine/render/waveform-canvas';

@Component({
  selector: 'app-studio',
  templateUrl: './studio.component.html',
  styleUrl: './studio.component.css',
})
export class StudioComponent implements AfterViewInit, OnDestroy {
  readonly store = inject(StudioStore);

  @ViewChild('mainWave') mainWaveRef?: ElementRef<HTMLCanvasElement>;
  @ViewChildren('stemWave') stemWaveRefs!: QueryList<ElementRef<HTMLCanvasElement>>;

  readonly stemDefs: Array<{ key: StemKey; label: string; color: string }> = [
    { key: 'vocals', label: 'Voz', color: '#38bdf8' },
    { key: 'other', label: 'Música / Otros', color: '#a855f7' },
    { key: 'drums', label: 'Batería', color: '#f59e0b' },
    { key: 'bass', label: 'Bajo', color: '#22c55e' },
  ];

  readonly playheadSec = signal(0);
  readonly isPlaying = signal(false);

  private rafId = 0;
  private dragging = false;
  private dragStartX = 0;
  private dragStartSec = 0;

  ngAfterViewInit(): void {
    const tick = () => {
      this.rafId = requestAnimationFrame(tick);
      const nowSec = this.store.audio.getCurrentTime();
      const dur = this.store.durationSec();
      const ratio = dur > 0 ? nowSec / dur : 0;
      this.playheadSec.set(nowSec);
      this.isPlaying.set(this.store.audio.isPlaying());

      const sel = this.store.selection();
      const isOrig = this.store.abMode() === 'A';
      const baseOverlay: WaveformOverlay = {
        selection: sel && dur > 0 ? { startRatio: sel.startSec / dur, endRatio: sel.endSec / dur } : null,
        regions: !isOrig && dur > 0
          ? this.store.regionEdits().map((r) => ({ startRatio: r.startSec / dur, endRatio: r.endSec / dur, mode: r.mode }))
          : [],
      };

      if (this.store.stemsReady() && this.stemWaveRefs) {
        const canvases = this.stemWaveRefs.toArray();
        const gains = this.store.stemGains();
        const masterScale = isOrig ? 1 : Math.pow(10, this.store.fx().masterGainDb / 20);
        this.stemDefs.forEach((def, idx) => {
          const el = canvases[idx]?.nativeElement;
          if (!el) return;
          const ch = this.store.getStemChannels(def.key);
          const scale = isOrig ? 1 : Math.min(1.8, gains[def.key] * masterScale);
          drawWaveform(el, ch, def.color, ratio, !isOrig && gains[def.key] <= 0.01, { ...baseOverlay, scale });
        });
      } else if (this.mainWaveRef) {
        const channels = isOrig ? this.store.originalChannels() : this.store.processedChannels();
        drawWaveform(
          this.mainWaveRef.nativeElement,
          channels,
          isOrig ? '#94a3b8' : '#38bdf8',
          ratio,
          false,
          baseOverlay,
        );
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  ngOnDestroy(): void {
    cancelAnimationFrame(this.rafId);
  }

  async togglePlay(): Promise<void> {
    if (this.store.numFrames() === 0) return;
    if (this.store.audio.isPlaying()) this.store.audio.pause();
    else await this.store.audio.play();
  }

  setAb(mode: 'A' | 'B'): void {
    this.store.abMode.set(mode);
    this.store.audio.setAbMode(mode);
  }

  onFileSelected(ev: Event): void {
    const file = (ev.target as HTMLInputElement).files?.[0];
    if (file) this.store.loadAudioFile(file);
  }

  onDrop(ev: DragEvent): void {
    ev.preventDefault();
    const file = ev.dataTransfer?.files?.[0];
    if (file) this.store.loadAudioFile(file);
  }

  onWavePointerDown(ev: PointerEvent): void {
    const dur = this.store.durationSec();
    if (dur <= 0) return;
    const el = ev.currentTarget as HTMLElement;
    el.setPointerCapture(ev.pointerId);
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / Math.max(1, rect.width)));
    this.dragging = true;
    this.dragStartX = ev.clientX;
    this.dragStartSec = ratio * dur;
  }

  onWavePointerMove(ev: PointerEvent): void {
    if (!this.dragging) return;
    const dur = this.store.durationSec();
    if (dur <= 0) return;
    if (Math.abs(ev.clientX - this.dragStartX) < 5) return;
    const rect = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / Math.max(1, rect.width)));
    const curSec = ratio * dur;
    this.store.selection.set({
      startSec: Math.min(this.dragStartSec, curSec),
      endSec: Math.max(this.dragStartSec, curSec),
    });
  }

  onWavePointerUp(ev: PointerEvent): void {
    if (!this.dragging) return;
    (ev.currentTarget as HTMLElement).releasePointerCapture(ev.pointerId);
    this.dragging = false;
    if (Math.abs(ev.clientX - this.dragStartX) < 5) {
      this.store.audio.seek(this.dragStartSec);
    }
  }

  toggleMuteStem(key: StemKey): void {
    const cur = this.store.stemGains()[key];
    this.store.setStemGain(key, cur > 0.01 ? 0 : 1);
  }

  soloStem(key: StemKey): void {
    for (const d of this.stemDefs) {
      this.store.setStemGain(d.key, d.key === key ? 1 : 0);
    }
  }

  updateEq(band: 'lowDb' | 'midDb' | 'highDb', val: string): void {
    this.store.activePreset.set(null);
    this.store.eq.update((e) => ({ ...e, [band]: Number(val) }));
    this.store.audio.setEq(this.store.eq());
  }

  async downloadMp3(): Promise<void> {
    if (this.store.numFrames() === 0) return;
    this.store.status.set('Renderizando EQ y codificando MP3...');
    try {
      const blob = await this.store.exportMp3Blob(this.store.abMode() === 'B');
      const cleanName = (this.store.exportFilename().trim() || 'audio-restaurado').replace(/[^a-zA-Z0-9_\- ]/g, '');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${cleanName}.mp3`;
      a.click();
      URL.revokeObjectURL(url);
      this.store.status.set(`Guardado como ${cleanName}.mp3 (con EQ y mejoras incluidas).`);
    } catch (e) {
      this.store.status.set(`Error MP3: ${e instanceof Error ? e.message : e}`);
    }
  }
}
