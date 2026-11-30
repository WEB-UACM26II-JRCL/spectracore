import { Injectable } from '@angular/core';

export interface ForensicReportDto {
  id: string;
  project_id: string | null;
  filename: string;
  sha256: string;
  file_size_bytes: number;
  sample_rate: number;
  bit_depth: number;
  channels: number;
  duration_sec: number;
  dc_offset: number;
  peak_dbfs: number;
  rms_dbfs: number;
  clipping_events: number;
  max_clip_run: number;
  estimated_cutoff_hz: number;
  verdict: 'CLEAN' | 'ANOMALIES_DETECTED';
  findings: string[];
  created_at: string;
}

export interface RoomDto {
  room_code: string;
  project_id: string | null;
  title: string;
  created_at: string;
  annotations?: Array<{
    id: string;
    author: string;
    t_sec: number;
    f_hz: number;
    comment: string;
    created_at: string;
  }>;
}

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly base = '/api/v1';

  async health(): Promise<{ status: string; sqlite_journal_mode: string; version: string }> {
    const res = await fetch(`${this.base}/health`);
    if (!res.ok) throw new Error('API no disponible');
    return res.json();
  }

  async createProject(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    const res = await fetch(`${this.base}/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }

  async getProject(id: string): Promise<Record<string, unknown>> {
    const res = await fetch(`${this.base}/projects/${id}`);
    if (!res.ok) throw new Error('Proyecto no encontrado');
    return res.json();
  }

  async uploadProjectAudio(id: string, wavBuffer: ArrayBuffer): Promise<void> {
    const res = await fetch(`${this.base}/projects/${id}/audio`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: wavBuffer,
    });
    if (!res.ok) throw new Error(await res.text());
  }

  async downloadProjectAudio(id: string): Promise<ArrayBuffer> {
    const res = await fetch(`${this.base}/projects/${id}/audio`);
    if (!res.ok) throw new Error('Audio de proyecto no encontrado');
    return res.arrayBuffer();
  }

  getBundleUrl(id: string): string {
    return `${this.base}/projects/${id}/bundle`;
  }

  async analyzeWav(wavBuffer: ArrayBuffer, filename: string, projectId?: string | null): Promise<ForensicReportDto> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/octet-stream',
      'X-Filename': filename,
    };
    if (projectId) headers['X-Project-Id'] = projectId;
    const res = await fetch(`${this.base}/forensics/analyze`, {
      method: 'POST',
      headers,
      body: wavBuffer,
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }

  async listForensicReports(): Promise<ForensicReportDto[]> {
    const res = await fetch(`${this.base}/forensics/reports`);
    if (!res.ok) throw new Error('No se pudo cargar el historial forense');
    return res.json();
  }

  async createRoom(title: string, projectId?: string | null): Promise<RoomDto> {
    const res = await fetch(`${this.base}/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, project_id: projectId ?? null }),
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }


  async exportMp3(wavBuffer: ArrayBuffer): Promise<Blob> {
    const res = await fetch(`${this.base}/export/mp3`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: wavBuffer,
    });
    if (!res.ok) throw new Error(await res.text());
    return res.blob();
  }


  async separateAudio(wavBuffer: ArrayBuffer): Promise<{ job_id: string; stems: Record<string, string> }> {
    const res = await fetch(`${this.base}/separate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: wavBuffer,
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }

  async fetchStemBuffer(url: string): Promise<ArrayBuffer> {
    const res = await fetch(url);
    if (!res.ok) throw new Error('No se pudo descargar la pista');
    return res.arrayBuffer();
  }

  async getRoom(roomCode: string): Promise<RoomDto> {
    const res = await fetch(`${this.base}/rooms/${roomCode}`);
    if (!res.ok) throw new Error('Sala no encontrada');
    return res.json();
  }
}
