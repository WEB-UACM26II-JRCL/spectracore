# SpectraCore — Especificación Funcional y Técnica (SDD)

## 1. Propósito del Sistema
Estación web de restauración espectral de audio, medición de sonoridad ITU-R BS.1770-4,
auditoría forense binaria de archivos WAV y revisión colaborativa en tiempo real,
construida sin librerías externas de UI, gráficos, DSP ni orquestación.

## 2. Alcance Funcional
- **F1 (Ingesta):** Carga de audio real (.wav, .mp3, .ogg, .flac) por Drag & Drop / File API, captura de micrófono en vivo y generador determinista de grabación de estudio contaminada (tope interactivo de 90 s para edición espectral).
- **F2 (Motor DSP Paralelo):** Web Worker nativo (`type: 'module'`) con `ArrayBuffer` transferibles. Radix-2 Cooley-Tukey FFT/IFFT, STFT/WOLA (75% overlap, Hann periódica) con caché de STFT directa en RAM del Worker, máscaras espectrales 2D suavizadas y filtro de Wiener.
- **F3 (Visualización GPU y 2D):** WebGL2 + GLSL 300 es a 60 FPS (espectrograma 2D lineal/logarítmico, colormaps Inferno/Viridis/Magma, textura R32F con bilineal manual y modo Cascada 3D interactivo) + Canvas 2D HiDPI (selección, waveform, Lissajous, medidor LUFS).
- **F4 (Audio y Mastering):** Web Audio API con conmutación A/B sincronizada por timestamp futuro (`ctx.currentTime + 0.02`) y crossfade suave de 15 ms sin drift ni clics, EQ paramétrico de 3 bandas y medidor real LUFS ITU-R BS.1770-4.
- **F5 (Exportación Binaria):** Codificador propio WAV PCM 16-bit little-endian en cliente.
- **F6 (Backend Forense y Persistencia):** FastAPI + Pydantic v2 + SQLite WAL (vía `asyncio.to_thread`), almacenamiento de proyectos y audio de sala (`/data/audio/`), análisis forense binario WAV no bloqueante (RIFF, SHA-256, DC offset, clipping, roll-off espectral por FFT Radix-2 sobre 16–32 ventanas) y exportación `.zip`.
- **F7 (Salas Colaborativas):** WebSockets nativos sincronizando cabezal, estado A/B, cursores tiempo-frecuencia, pines persistidos y el audio de la sesión (semilla determinista para muestra sintética o descarga de `/api/v1/projects/{id}/audio` para archivos subidos).

## 3. Criterios de Aceptación Verificables
- **CA01:** FFT/IFFT Radix-2 cumple el teorema de Parseval y reconstruye señales de prueba con error RMS < 1e-5.
- **CA02:** STFT -> WOLA (Hann periódica, N=2048, hop=512) sin máscaras reconstruye con ganancia unitaria (error pico < 1e-4 en región estable).
- **CA03:** Una máscara espectral centrada en 60 Hz atenúa un tono puro de 60 Hz en >= 24 dB sin variar en más de 0.5 dB un tono simultáneo de 1000 Hz.
- **CA04:** El filtro de Wiener sobre señal sintética contaminada incrementa la SNR en >= 8 dB verificables en Vitest 5.
- **CA05:** El medidor LUFS ITU-R BS.1770-4 reporta **-20.00 LUFS (±0.15 LU)** para una onda senoidal mono de 1 kHz a -20 dBFS RMS (la ganancia +0.691 dB del filtro K-weighting a 1 kHz compensa el offset -0.691) y devuelve `-Infinity` ante silencio bajo la compuerta de -70 LUFS.
- **CA06:** El codificador WAV binario genera cabeceras RIFF/WAVE/fmt/data válidas byte a byte y decodificables por Python y navegadores.
- **CA07:** WebGL2 mantiene 60 FPS estables (frame time promedio < 16.6 ms) en 2D y Cascada 3D.
- **CA08:** STFT, edición espectral y exportación WAV corren en Web Worker nativo con transferibles sin bloquear el hilo principal (long tasks < 50 ms) y cacheando la STFT directa para re-ediciones instantáneas.
- **CA09:** FastAPI valida payloads con Pydantic v2, aplica CORS estricto y opera SQLite en modo WAL (`PRAGMA journal_mode = wal`) sin bloquear el event loop.
- **CA10:** El endpoint forense analiza un WAV real vía `application/octet-stream` en < 100 ms promedio, devuelve métricas deterministas + SHA-256 y genera un `.zip` válido.
- **CA11:** Dos clientes en la misma sala WebSocket cargan el mismo audio (sintético por semilla o WAV desde backend) y sincronizan pines y cabezal en < 100 ms local.
- **CA12:** Despliegue completo únicamente con Docker puro (`docker network`, `docker build` con `node:24-alpine` + Nginx, `docker run`, sin Docker Compose) accesible en `http://localhost:8080`.
