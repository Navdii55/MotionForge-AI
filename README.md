# MotionForge AI

**Your Movement. Digital Reality.**

MotionForge AI is a markerless motion capture and 3D character animation studio. The React, TypeScript, and Three.js frontend includes deterministic Preview sequences, an articulated 21-bone humanoid rig, a 33-landmark skeleton inspector, a timeline editor, analytics, and local library persistence. The Phase 0 Python backend provides the health endpoint for the frontend's REST integration.

## Tech Stack

- **UI & State**: React 19, TypeScript, Vite, Tailwind CSS v4, Radix/Shadcn UI primitives, Zustand, Motion
- **3D Graphics**: Three.js, React Three Fiber, Drei (`RoomEnvironment` studio IBL, `OrbitControls`, `GLTFLoader`)
- **Analytics**: Recharts
- **Phase 0 backend** — Python 3.12, FastAPI, Uvicorn

## Quick Start

Use Node.js 22 and run these commands from the repository root in PowerShell.

```powershell
# Install dependencies
npm ci

# Run development server (port 3000)
npm run dev

# Type-check and build production bundle
npm run lint
npm run build
```

## Phase 0 backend on Windows PowerShell

From the repository root, confirm that `python --version` reports Python 3.12.10. Run the following setup once.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r .\backend\requirements.txt
Copy-Item .\backend\.env.example .\backend\.env
```

Start the API with these settings and stop it with `Ctrl+C`.

```powershell
.\.venv\Scripts\python.exe -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000 --env-file .\backend\.env
```

Check the endpoint in another PowerShell window. Run the tests from the repository root.

```powershell
Invoke-RestMethod http://127.0.0.1:8000/api/health | ConvertTo-Json -Depth 5
.\.venv\Scripts\python.exe -m pytest .\backend\tests
```

`GET /api/health` returns `status: "ok"`, the API version, and a capability map with every Live feature set to `false`. Uvicorn logs startup, HTTP access, and server errors to the console.

### Environment configuration

Copy the root `.env.example` to the root `.env` if you need to override `VITE_API_URL`.

```env
VITE_API_URL="http://127.0.0.1:8000"
```

`MOTIONFORGE_CORS_ORIGINS` in `backend/.env` accepts a comma-separated list of loopback HTTP origins. The defaults cover `localhost` and `127.0.0.1` on ports 3000 and 5173. Add the exact local frontend origin if Vite runs on another port. The server also starts with defaults when `--env-file` is omitted.

## Operating Modes

1. **Preview Mode**
   - Works standalone with zero backend dependency.
   - Provides 7 deterministic articulated 3D motion sequences (`Idle`, `Walking`, `Running`, `Dancing`, `Squatting`, `Martial Arts`, `Arm Gestures`).
   - Supports optional browser webcam preview only when explicitly enabled by the user (does not claim AI tracking).
   - Persists Preview recordings and export history locally in IndexedDB.
2. **Live AI Mode**
   - Shows the connection status of the Python API. The existing device lookup receives HTTP 404 in Phase 0 and falls back to an empty device list.
   - Camera capture, pose inference, MJPEG, WebSocket streaming, recordings, and server-side exports are future backend work.

## Current Limitations & Future Backend Features

- **BVH, GLB, and FBX Exports**: Disabled in the UI until the Python backend `/api/exports` and optional Blender exporter pipeline are connected. Valid **JSON** and **CSV** exports work natively in the browser.
- **Live controls** can become enabled when the health check succeeds because some controls gate on backend connectivity. Attempts to use unavailable REST endpoints receive HTTP 404.
- **Hand & Face Landmarkers**: Hand curl and face blendshape tracks are driven by demonstration fixtures in Preview mode and gated on backend capability flags in Live AI mode.

## Architecture notes

- The implementation plan places the API in Phase 4. The current Phase 0 brief brings forward the FastAPI shell and health check.
- The technical requirements show the frontend under `frontend/` on port 5173. The existing Vite app occupies the repository root and starts on port 3000.
- The frontend currently computes joint angles from Live packets and smooths recorded motion for playback. Core Live motion processing and analytics belong in Python as those services are implemented. Preview uses local motion fixtures and browser JSON/CSV exports.
- The pose contract identifies landmarks by ID. The frontend validator accepts shorter arrays, while the Live adapter reads hips at array positions 23 and 24. Packet ordering and missing-joint behavior need to be aligned before integrating the stream.

## Project Documentation

Authoritative architecture, product, and backend contract documents are preserved under `docs/`:

- `docs/BACKEND_SCHEMA.md`
- `docs/PRD.md`
- `docs/TRD.md`
- `docs/UI_UX.md`
- `docs/WORKFLOW.md`
- `docs/IMPLEMENTATION_PLAN.md`
