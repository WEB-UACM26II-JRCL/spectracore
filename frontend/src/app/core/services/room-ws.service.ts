import { Injectable, signal } from '@angular/core';
import { OverlayPin, RemoteCursor } from '../../engine/render/overlay-canvas';

export interface TransportSyncMsg {
  playheadSec: number;
  isPlaying: boolean;
  abMode: 'A' | 'B';
  sender?: string;
}

@Injectable({ providedIn: 'root' })
export class RoomWsService {
  readonly connected = signal(false);
  readonly roomCode = signal<string | null>(null);
  readonly participants = signal<string[]>([]);
  readonly pins = signal<OverlayPin[]>([]);
  readonly remoteCursors = signal<RemoteCursor[]>([]);
  readonly lastTransport = signal<TransportSyncMsg | null>(null);

  private ws: WebSocket | null = null;
  private lastCursorSent = 0;

  connect(roomCode: string, alias: string): void {
    this.disconnect();
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${location.host}/ws/rooms/${encodeURIComponent(roomCode)}?alias=${encodeURIComponent(alias)}`;
    const ws = new WebSocket(url);
    this.ws = ws;
    this.roomCode.set(roomCode);

    ws.onopen = () => this.connected.set(true);
    ws.onclose = () => this.connected.set(false);
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'room_state') {
        this.participants.set(msg.participants ?? []);
        this.pins.set(
          (msg.annotations ?? []).map((a: Record<string, unknown>) => ({
            id: String(a['id']),
            author: String(a['author']),
            tSec: Number(a['t_sec']),
            fHz: Number(a['f_hz']),
            comment: String(a['comment']),
          })),
        );
        if (msg.transport) this.lastTransport.set(msg.transport);
      } else if (msg.type === 'participants_update') {
        this.participants.set(msg.participants ?? []);
      } else if (msg.type === 'transport_sync') {
        this.lastTransport.set({
          playheadSec: msg.playheadSec,
          isPlaying: msg.isPlaying,
          abMode: msg.abMode,
          sender: msg.sender,
        });
      } else if (msg.type === 'annotation_added' && msg.annotation) {
        const a = msg.annotation;
        this.pins.update((list) => [
          ...list,
          { id: a.id, author: a.author, tSec: a.t_sec, fHz: a.f_hz, comment: a.comment },
        ]);
      } else if (msg.type === 'annotation_deleted') {
        this.pins.update((list) => list.filter((p) => p.id !== msg.annotationId));
      } else if (msg.type === 'cursor_hover') {
        this.remoteCursors.update((list) => {
          const rest = list.filter((c) => c.alias !== msg.alias);
          return [...rest, { alias: msg.alias, tSec: msg.tSec, fHz: msg.fHz }];
        });
      }
    };
  }

  sendTransport(playheadSec: number, isPlaying: boolean, abMode: 'A' | 'B'): void {
    this.send({ type: 'transport_sync', playheadSec, isPlaying, abMode });
  }

  addAnnotation(tSec: number, fHz: number, comment: string): void {
    this.send({ type: 'annotation_add', tSec, fHz, comment });
  }

  deleteAnnotation(annotationId: string): void {
    this.send({ type: 'annotation_delete', annotationId });
  }

  sendCursor(tSec: number, fHz: number): void {
    const now = performance.now();
    if (now - this.lastCursorSent < 33) return;
    this.lastCursorSent = now;
    this.send({ type: 'cursor_hover', tSec, fHz });
  }

  disconnect(): void {
    this.ws?.close();
    this.ws = null;
    this.connected.set(false);
    this.roomCode.set(null);
    this.remoteCursors.set([]);
  }

  private send(payload: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }
}
