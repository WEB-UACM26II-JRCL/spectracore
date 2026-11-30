# SpectraCore — Plan Técnico de Implementación

1. **Núcleo Matemático/DSP Puro (`frontend/src/app/engine/dsp/`):** TypeScript estricto sin DOM ni Angular. Reutilizado idénticamente por el Web Worker y Vitest 5.
2. **Concurrencia y Audio (`frontend/src/app/engine/worker/` y `audio/`):** Web Worker nativo (`new URL('./dsp.worker', import.meta.url)`) con caché de STFT directa y `AudioEngineService` con A/B sincronizado (`currentTime + 0.02`, crossfade 15 ms).
3. **Motor Gráfico GPU/2D (`frontend/src/app/engine/render/`):** WebGL2 + GLSL 300 es (`R32F` con interpolación bilineal manual en shader + Cascada 3D con Mat4 propia) y Canvas 2D HiDPI.
4. **Capa Angular 22 Zoneless (`frontend/src/app/`):** Standalone, Signals (`StudioStore`), rutas lazy (`/studio`, `/forensics`, `/room/:id`), CSS nativo Dark/Light DAW.
5. **Backend Forense y Tiempo Real (`backend/app/`):** FastAPI + Pydantic v2 + SQLite WAL (`asyncio.to_thread`) + analizador binario WAV puro (`array`/`memoryview` + FFT Radix-2 N=1024 sobre 16-32 ventanas) + almacenamiento de audio de sala + Hub WebSocket.
6. **Infraestructura Docker Puro (`docker/`):** `node:24-alpine` -> `nginx:1.27-alpine` para frontend; `python:3.14-slim` para backend; red `spectracore-net` y volumen `spectracore-data`.
