# SpectraCore

Aplicación web tipo DAW para **separación de pistas con IA, restauración y edición de audio** en el navegador, empaquetada en contenedores Docker puros.

## Características principales

- **Separación de pistas con IA (Demucs htdemucs):** Divide canciones o grabaciones en 4 pistas independientes (**Voz**, **Música / Otros**, **Batería** y **Bajo**) con visualización multipista en Canvas 2D y controles de **Solo**, **Silenciar** y volumen por pista.
- **Comparación A/B en tiempo real:** Alterna al instante entre **Original (Solo Escucha)** con *bypass* total y **Restaurado (Editable)** sin perder la reproducción en loop.
- **Edición directa en la forma de onda:** Arrastra sobre cualquier pista para seleccionar un rango y **Recortar**, **Silenciar tramo** o **Bajar volumen (-12 dB)** con opción de deshacer y restaurar la duración original.
- **Modo manual y Presets rápidos:**
  - **Presets de 1 clic:** *Voz Clara*, *Quitar Chillido*, *Más Cuerpo* y *Nivelar Volumen*.
  - **Dinámica y restauración:** Detector y corrector de saturación (*de-clipper*), Nivelador / Compresor, Puerta de Ruido (*Noise Gate*), Volumen Maestro y **EQ de 3 bandas** (*Graves, Medios, Agudos*).
- **Exportación fiel a MP3:** Permite elegir el nombre del archivo y renderiza el EQ mediante OfflineAudioContext antes de codificar a MP3 en el backend con **FFmpeg**.
- **Capacidad:** Soporta audios de hasta **5 minutos (120 MB)** en formatos MP3, WAV, M4A y OGG.

## Stack tecnológico

| Capa | Tecnologías |
| :--- | :--- |
| **Frontend** | Angular 22 (Standalone Components, Signals, Zoneless), TypeScript, Canvas 2D, Web Audio API, Nginx |
| **Backend** | Python 3.11, FastAPI, Uvicorn, PyTorch (CPU) + Demucs, FFmpeg, SQLite (modo WAL) |
| **Infraestructura** | Docker (red aislada spectracore-net + volumen persistente spectracore-data) |

## Estructura del proyecto

```text
spectracore/
├── backend/          # API FastAPI, integración Demucs, FFmpeg y SQLite
├── frontend/         # SPA Angular 22, motor DSP/Audio, render de ondas y nginx.conf
├── docs/sdd/         # Documentación de diseño y especificaciones
└── .gitignore
```

## Despliegue con Docker

### 1. Crear red y volumen persistente

```bash
docker network create spectracore-net
docker volume create spectracore-data
```

### 2. Construir las imágenes

```bash
docker build -t spectracore-api:1.0 ./backend
docker build -t spectracore-web:1.0 ./frontend
```

### 3. Levantar los contenedores

```bash
docker run -d --name spectracore-api \
  --network spectracore-net \
  -v spectracore-data:/data \
  -e DB_PATH=/data/spectracore.db \
  -e ALLOWED_ORIGINS=http://localhost:8080,http://127.0.0.1:8080 \
  spectracore-api:1.0

docker run -d --name spectracore-web \
  --network spectracore-net \
  -p 8080:80 \
  spectracore-web:1.0
```

Abre **http://localhost:8080** en tu navegador.

### Reinicio rápido (si ya construiste los contenedores)

```bash
docker start spectracore-api spectracore-web
```

## Endpoints principales de la API

- GET /api/v1/health — Estado del servidor y modo WAL de SQLite.
- POST /api/v1/separate — Separa un audio WAV en 4 pistas mediante Demucs (htdemucs en CPU).
- GET /api/v1/separate/{job_id}/{stem} — Descarga cada pista generada (vocals, other, drums, bass).
- POST /api/v1/export/mp3 — Convierte el audio procesado a MP3 mediante FFmpeg.
