# SpectraCore — Tablero de Tareas Verificables

- [ ] **T01 (Fase 0):** Inicializar monorepo Git, SDD, entorno Python 3.14 (FastAPI) y esqueleto Angular 22 Zoneless + Vitest 5.
- [x] **T02 (Fase 1):** Motor DSP puro (FFT/IFFT, STFT/WOLA, máscaras, Wiener, LUFS BS.1770-4, WAV codec, señal sintética determinista) + suite Vitest 5. [CA01..CA06]
- [x] **T03 (Fase 2):** Web Worker nativo con caché STFT y Transferables + AudioEngineService (A/B sin drift, EQ 3 bandas, micrófono). [CA08]
- [ ] **T04 (Fase 3):** Renderizador WebGL2 + GLSL 300 es (2D + Cascada 3D) y overlays Canvas 2D HiDPI (selección, waveform, Lissajous, LUFS). [CA07]
- [x] **T05 (Fase 4):** Backend FastAPI + SQLite WAL (`asyncio.to_thread`), endpoints de proyectos + audio de sala, motor forense WAV puro y bundler `.zip` + `unittest`. [CA09, CA10]
- [ ] **T06 (Fase 5):** Hub WebSocket nativo en FastAPI + servicios REST/WS en Angular con sincronización de audio y pines. [CA11]
- [x] **T07 (Fase 6):** UI completa DAW en Angular 22 Zoneless (rutas lazy `/studio`, `/forensics`, `/room/:id`, Dark/Light, `<dialog>`, telemetría FPS/DSP). [CA07..CA11]
- [ ] **T08 (Fase 7):** Dockerfiles puros (`node:24-alpine` + Nginx, `python:3.14-slim`), `nginx.conf`, script de verificación y validación en `:8080`. [CA12]
