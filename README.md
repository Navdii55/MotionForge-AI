# MotionForge AI — Studio Frontend

**Your Movement. Digital Reality.**

MotionForge AI is a markerless AI-powered motion capture and 3D character animation studio. This repository contains the interactive React + TypeScript + Three.js frontend application, complete with Preview demonstration sequences, an articulated 21-bone humanoid rig, a 33-landmark 3D skeleton inspector, timeline editor, analytics, local library persistence, and typed REST/WebSocket integration ready for the Python FastAPI + MediaPipe backend.

## Tech Stack

- **UI & State**: React 19, TypeScript, Vite, Tailwind CSS v4, Radix/Shadcn UI primitives, Zustand, Motion
- **3D Graphics**: Three.js, React Three Fiber, Drei (`RoomEnvironment` studio IBL, `OrbitControls`, `GLTFLoader`)
- **Analytics**: Recharts
- **Planned Computer Vision Backend**: Python 3.12, FastAPI, OpenCV, MediaPipe, PyTorch, NumPy, SciPy, SQLite, WebSocket, Blender Python API

> **Important Scope Note**: The Python AI inference engine is not bundled in this frontend repository. Preview mode runs deterministic articulated 3D demonstration animations locally without any backend or API keys. Live AI mode connects strictly to the Python FastAPI server (`VITE_API_URL`, default `http://127.0.0.1:8000`) and displays an honest disconnected state if the server is offline.

## Quick Start

```bash
# Install dependencies
npm install

# Run development server (port 3000)
npm run dev

# Type-check and build production bundle
npm run lint
npm run build
```

## Environment Configuration

Copy `.env.example` to `.env` if you need to override the Python FastAPI backend endpoint:

```env
VITE_API_URL="http://127.0.0.1:8000"
```

## Operating Modes

1. **Preview Mode**
   - Works standalone with zero backend dependency.
   - Provides 7 deterministic articulated 3D motion sequences (`Idle`, `Walking`, `Running`, `Dancing`, `Squatting`, `Martial Arts`, `Arm Gestures`).
   - Supports optional browser webcam preview only when explicitly enabled by the user (does not claim AI tracking).
   - Persists Preview recordings and export history locally in IndexedDB.
2. **Live AI Mode**
   - Polls `GET /api/health` and `GET /api/devices`.
   - Starts/stops Python-owned camera capture (`POST /api/capture/start`, `POST /api/capture/stop`), streams MJPEG frames (`GET /api/capture/{id}/preview`), and receives canonical `RH_Y_UP_HIP_RELATIVE` pose packets over `WebSocket /ws/pose`.
   - Discards stale/out-of-order WebSocket packets (`seq <= lastSeq || t_ms < lastTimestampMs`) and never falls back to fake AI data.

## Current Limitations & Future Backend Features

- **BVH, GLB, and FBX Exports**: Disabled in the UI until the Python backend `/api/exports` and optional Blender exporter pipeline are connected. Valid **JSON** and **CSV** exports work natively in the browser.
- **Video File Processing (`Import Video`)**: Queues multipart uploads to `POST /api/video/process` when the Python backend is connected; disabled/notified in Preview mode.
- **Hand & Face Landmarkers**: Hand curl and face blendshape tracks are driven by demonstration fixtures in Preview mode and gated on backend capability flags in Live AI mode.

## Project Documentation

Authoritative architecture, product, and backend contract documents are preserved under `docs/`:

- `docs/BACKEND_SCHEMA.md`
- `docs/PRD.md`
- `docs/TRD.md`
- `docs/UI_UX.md`
- `docs/WORKFLOW.md`
- `docs/IMPLEMENTATION_PLAN.md`
