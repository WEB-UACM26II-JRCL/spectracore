import array
import hashlib
import math
import struct
import sys
from typing import Any


def _radix2_fft_mag(samples: list[float]) -> list[float]:
    n = len(samples)
    re = list(samples)
    im = [0.0] * n

    j = 0
    for i in range(1, n):
        bit = n >> 1
        while j & bit:
            j ^= bit
            bit >>= 1
        j ^= bit
        if i < j:
            re[i], re[j] = re[j], re[i]

    step = 2
    while step <= n:
        half = step >> 1
        angle = -2.0 * math.pi / step
        w_step_r = math.cos(angle)
        w_step_i = math.sin(angle)
        for i in range(0, n, step):
            wr, wi = 1.0, 0.0
            for k in range(half):
                idx1 = i + k
                idx2 = idx1 + half
                tr = re[idx2] * wr - im[idx2] * wi
                ti = re[idx2] * wi + im[idx2] * wr
                re[idx2] = re[idx1] - tr
                im[idx2] = im[idx1] - ti
                re[idx1] += tr
                im[idx1] += ti
                wr, wi = wr * w_step_r - wi * w_step_i, wr * w_step_i + wi * w_step_r
        step <<= 1

    half_n = (n >> 1) + 1
    return [math.hypot(re[k], im[k]) for k in range(half_n)]


def analyze_wav_bytes(raw: bytes, filename: str = "upload.wav") -> dict[str, Any]:
    if len(raw) < 44:
        raise ValueError("Archivo demasiado pequeno para ser un WAV valido")
    if raw[0:4] != b"RIFF" or raw[8:12] != b"WAVE":
        raise ValueError("Cabecera magica invalida: se esperaba RIFF....WAVE")

    sha256_hex = hashlib.sha256(raw).hexdigest()
    offset = 12
    audio_format = channels = sample_rate = bit_depth = data_size = 0
    data_offset = -1

    while offset + 8 <= len(raw):
        chunk_id = raw[offset : offset + 4]
        chunk_size = struct.unpack_from("<I", raw, offset + 4)[0]
        payload = offset + 8
        if chunk_id == b"fmt ":
            if chunk_size < 16 or payload + 16 > len(raw):
                raise ValueError("Chunk fmt corrupto")
            audio_format, channels, sample_rate, _, _, bit_depth = struct.unpack_from("<HHIIHH", raw, payload)
        elif chunk_id == b"data":
            data_offset = payload
            data_size = min(chunk_size, len(raw) - payload)
            break
        offset = payload + chunk_size + (chunk_size & 1)
    if audio_format != 1 or bit_depth != 16 or channels not in (1, 2) or data_offset < 0:
        raise ValueError("Formato WAV no soportado (se requiere PCM 16-bit, 1 o 2 canales)")
    if sample_rate < 8000 or sample_rate > 192000:
        raise ValueError(f"Frecuencia de muestreo fuera de rango: {sample_rate}")

    usable_bytes = data_size - (data_size % (channels * 2))
    if usable_bytes <= 0:
        raise ValueError("El chunk data no contiene muestras de audio")

    pcm = array.array("h")
    pcm.frombytes(memoryview(raw)[data_offset : data_offset + usable_bytes])
    if sys.byteorder != "little":
        pcm.byteswap()

    total_samples = len(pcm)
    num_frames = total_samples // channels
    duration_sec = num_frames / sample_rate

    sum_val = sum_sq = 0.0
    peak_abs = clipping_events = max_clip_run = current_run = 0
    for s in pcm:
        sum_val += s
        sum_sq += s * s
        av = -s if s < 0 else s
        if av > peak_abs:
            peak_abs = av
        if av >= 32760:
            current_run += 1
            if current_run > max_clip_run:
                max_clip_run = current_run
            if current_run == 3:
                clipping_events += 1
        else:
            current_run = 0

    dc_offset = (sum_val / total_samples) / 32768.0
    rms_norm = math.sqrt(sum_sq / total_samples) / 32768.0
    peak_norm = peak_abs / 32768.0
    peak_dbfs = 20.0 * math.log10(peak_norm) if peak_norm > 1e-12 else -120.0
    rms_dbfs = 20.0 * math.log10(rms_norm) if rms_norm > 1e-12 else -120.0

    fft_n = 1024
    half_bins = (fft_n >> 1) + 1
    avg_mag = [0.0] * half_bins
    hann = [0.5 * (1.0 - math.cos(2.0 * math.pi * i / fft_n)) for i in range(fft_n)]
    if num_frames >= fft_n:
        num_windows = min(24, max(1, num_frames // fft_n))
        stride = max(1, (num_frames - fft_n) // max(1, num_windows - 1)) if num_windows > 1 else 0
        for w in range(num_windows):
            start_frame = w * stride
            buf = [
                ((pcm[(start_frame + i) * channels] if channels == 1 else 0.5 * (pcm[(start_frame + i) * channels] + pcm[(start_frame + i) * channels + 1])) / 32768.0) * hann[i]
                for i in range(fft_n)
            ]
            mags = _radix2_fft_mag(buf)
            for k in range(half_bins):
                avg_mag[k] += mags[k]
        for k in range(half_bins):
            avg_mag[k] /= num_windows

    max_mag = max(avg_mag[1:], default=0.0)
    cutoff_bin = half_bins - 1
    if max_mag > 1e-9:
        threshold = max_mag * 0.003
        for k in range(half_bins - 1, 0, -1):
            if avg_mag[k] >= threshold:
                cutoff_bin = k
                break
    estimated_cutoff_hz = round(cutoff_bin * (sample_rate / fft_n), 1)

    findings: list[str] = []
    if abs(dc_offset) > 0.005:
        findings.append(f"Desplazamiento DC detectable ({dc_offset:+.4f}).")
    if clipping_events > 0:
        findings.append(f"Saturacion digital: {clipping_events} eventos (racha max {max_clip_run} muestras).")
    nyquist = sample_rate * 0.5
    if nyquist >= 20000 and estimated_cutoff_hz < 16500:
        findings.append(f"Corte espectral abrupto en ~{estimated_cutoff_hz:.0f} Hz (posible recodificacion lossy).")
    if not findings:
        findings.append("Integridad RIFF/PCM limpia: sin clipping severo, DC minimo y ancho de banda consistente.")

    is_clean = clipping_events == 0 and abs(dc_offset) <= 0.005 and not (nyquist >= 20000 and estimated_cutoff_hz < 16500)
    return {
        "filename": filename, "sha256": sha256_hex, "file_size_bytes": len(raw),
        "sample_rate": sample_rate, "bit_depth": bit_depth, "channels": channels,
        "duration_sec": round(duration_sec, 4), "dc_offset": round(dc_offset, 6),
        "peak_dbfs": round(peak_dbfs, 2), "rms_dbfs": round(rms_dbfs, 2),
        "clipping_events": clipping_events, "max_clip_run": max_clip_run,
        "estimated_cutoff_hz": estimated_cutoff_hz,
        "verdict": "CLEAN" if is_clean else "ANOMALIES_DETECTED", "findings": findings,
    }
