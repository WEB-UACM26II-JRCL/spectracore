import { DecodedWav } from './types';

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

function readAscii(view: DataView, offset: number, length: number): string {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += String.fromCharCode(view.getUint8(offset + i));
  }
  return out;
}

export function encodeWavPcm16(
  channels: readonly Float32Array[],
  sampleRate: number,
): ArrayBuffer {
  if (channels.length === 0) {
    throw new Error('At least one audio channel is required');
  }
  const numChannels = channels.length;
  const numSamples = channels[0].length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = numSamples * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    for (let c = 0; c < numChannels; c++) {
      let s = channels[c][i];
      if (!Number.isFinite(s)) s = 0;
      if (s > 1) s = 1;
      else if (s < -1) s = -1;
      const pcm = s < 0 ? Math.max(-32768, Math.round(s * 32768)) : Math.min(32767, Math.round(s * 32768));
      view.setInt16(offset, pcm, true);
      offset += 2;
    }
  }
  return buffer;
}

export function decodeWavPcm16(buffer: ArrayBuffer): DecodedWav {
  if (buffer.byteLength < 44) {
    throw new Error('WAV buffer too small');
  }
  const view = new DataView(buffer);
  if (readAscii(view, 0, 4) !== 'RIFF' || readAscii(view, 8, 4) !== 'WAVE') {
    throw new Error('Invalid RIFF/WAVE header');
  }

  let offset = 12;
  let audioFormat = 0;
  let numChannels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= buffer.byteLength) {
    const chunkId = readAscii(view, offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);
    const payloadOffset = offset + 8;

    if (chunkId === 'fmt ') {
      audioFormat = view.getUint16(payloadOffset, true);
      numChannels = view.getUint16(payloadOffset + 2, true);
      sampleRate = view.getUint32(payloadOffset + 4, true);
      bitsPerSample = view.getUint16(payloadOffset + 14, true);
    } else if (chunkId === 'data') {
      dataOffset = payloadOffset;
      dataSize = Math.min(chunkSize, buffer.byteLength - payloadOffset);
      break;
    }
    offset = payloadOffset + chunkSize + (chunkSize & 1);
  }

  if (audioFormat !== 1 || bitsPerSample !== 16 || numChannels < 1 || dataOffset < 0) {
    throw new Error('Unsupported WAV format (expected uncompressed PCM 16-bit)');
  }

  const numFrames = Math.floor(dataSize / (numChannels * 2));
  const channels: Float32Array[] = [];
  for (let c = 0; c < numChannels; c++) {
    channels.push(new Float32Array(numFrames));
  }

  let pos = dataOffset;
  for (let i = 0; i < numFrames; i++) {
    for (let c = 0; c < numChannels; c++) {
      channels[c][i] = view.getInt16(pos, true) / 32768;
      pos += 2;
    }
  }
  return { sampleRate, channels };
}
