<div align="center">

# MotionForge AI

### Your Movement. Digital Reality.

**Markerless motion capture • 3D character animation • Real-time avatar retargeting**

![Python](https://img.shields.io/badge/Python-3.12-3776AB?style=for-the-badge&logo=python&logoColor=white)
![React](https://img.shields.io/badge/React-19-20232A?style=for-the-badge&logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-111111?style=for-the-badge&logo=threedotjs)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white)
![OpenCV](https://img.shields.io/badge/OpenCV-5C3EE8?style=for-the-badge&logo=opencv&logoColor=white)
![MediaPipe](https://img.shields.io/badge/MediaPipe-Tracking-0097A7?style=for-the-badge)

![Phase](https://img.shields.io/badge/Phase-6.6%20Implemented-16a34a?style=flat-square)
![Backend tests](https://img.shields.io/badge/Backend%20tests-70%20passed-16a34a?style=flat-square)
![Frontend tests](https://img.shields.io/badge/Frontend%20tests-33%20passed-16a34a?style=flat-square)
![Acceptance](https://img.shields.io/badge/Physical%20webcam%20acceptance-Pending-orange?style=flat-square)

[Features](#key-features) • [Architecture](#system-architecture) • [Quick Start](#quick-start) • [Avatar Guide](#avatar-quick-guide) • [Benchmarks](#performance-and-validation) • [Roadmap](#development-roadmap) • [Documentation](#project-documentation)

</div>

---

## Overview

MotionForge AI transforms ordinary camera input into estimated 3D body and hand motion and transfers it onto rigged humanoid characters. It combines a local Python computer vision engine with a React and Three.js animation studio, without requiring wearable motion capture markers.

Phase 6.6 integrates body and finger retargeting, limb inverse kinematics, camera-relative root motion, foot locking and local custom avatar import. Preview Mode also offers deterministic animation sequences, timeline editing, analytics and local persistence independently of the backend.

## Key features

| Capability | What it delivers |
|---|---|
| Body tracking | 33 body landmarks and hip-relative 3D reconstruction |
| Hand tracking | 21 landmarks per hand; up to 75 total body and hand landmarks |
| Avatar retargeting | 21 body roles and 30 rotating finger bones on the bundled rig |
| Motion stabilization | One Euro filtering, confidence gating and tracking-loss recovery |
| Limb IK | Two-bone solving with fixed limb lengths and reach limits |
| Root motion and foot locking | Bounded lateral/vertical motion and estimated level-ground contact |
| Custom avatars | Local GLB/GLTF import, automatic and manual bone mapping |
| Live streaming | Shared FastAPI worker, compact WebSocket v2 and MJPEG preview |
| Preview studio | Deterministic sequences, timeline, analytics, IndexedDB and JSON/CSV export |

## System architecture

```mermaid
flowchart TD
    A[Camera or diagnostic video] --> B[OpenCV capture]
    B --> C[MediaPipe pose and hand inference]
    C --> D[Canonical 3D reconstruction]
    D --> E[Temporal stabilization]
    E --> F[FastAPI shared tracking worker]
    F --> G[WebSocket pose stream]
    F --> H[MJPEG preview]
    G --> I[React and Three.js studio]
    H --> I
    I --> J[Body and finger retargeting]
    K[Local rigged GLB or GLTF] --> J
    J --> L[IK, root motion and foot locking]
    L --> M[Animated humanoid]
    I --> N[Live analytics and skeleton inspection]
```

Video input above refers to diagnostic/fixture processing; Live browser video upload is not implemented.

## Avatar quick guide

1. Install the dependencies and tracking models using [Quick Start](#quick-start) and [model setup](#phase-11-body-and-hand-tracking-cli).
2. Start FastAPI and Vite, select **Live AI**, enable **Track hands**, and start capture.
3. Open **Avatar Mode**. Stand fully visible with arms at your sides and both palms open.
4. Select **Calibrate**, check hand readiness, then **Start Retargeting**.
5. Try **Limb IK**, **Root Motion**, **Foot Locking**, and the rig inspector.
6. Optionally import a compatible avatar, review mapping coverage and recalibrate.

<details>
<summary><b>Custom avatar compatibility</b></summary>

- glTF 2.0 GLB or self-contained GLTF; embedded PNG/JPEG textures only.
- Maximum 32 MiB, 250,000 rendered vertices, 2048 × 2048 per texture and 16 megapixels total.
- Weighted humanoid skeleton with positive uniform joint scales; A-pose or T-pose.
- Required hips, spine and bilateral arm/leg chains; fingers and other optional roles may be absent.
- Mixamo and Blender-style names are recognized; manual mapping is supported.
- No external asset references, compressed assets or embedded animation playback in this phase.
- Imports remain local to the current Avatar Mode visit.

</details>

## Performance and validation

| Metric | Latest reported result |
|---|---:|
| Backend tests | 70 passed |
| Frontend tests | 33 passed |
| Default avatar body mapping | 21/21 |
| Default avatar finger mapping | 30/30 |
| Default avatar skin joints | 65 |

| Phase 6.6 preset | Prerecorded backend processed FPS |
|---|---:|
| Performance | 11.70 |
| Balanced | 11.37 |
| Quality | 7.11 |

These are reported short prerecorded integration measurements, not physical webcam or RTX 2050 rendering benchmarks. Physical acceptance and sensor-to-display latency remain unverified. See [Phase 6 final acceptance](#phase-6-final-acceptance) and [Phase 5.1 latency](#phase-51-live-latency) for detailed results.

## Development roadmap

- [x] Phase 0 — Application foundation
- [x] Phase 1 / 1.1 — Body and hand tracking
- [x] Phase 2 — Unified 3D reconstruction
- [x] Phase 3 — Motion stabilization
- [x] Phase 4 — Backend capture and streaming
- [x] Phase 5 / 5.1 — Live AI integration and latency refinement
- [x] Phase 6.1 — Avatar foundation
- [x] Phase 6.2 — Body retargeting
- [x] Phase 6.3 — Hand and finger retargeting
- [x] Phase 6.4 — IK, root motion and foot locking
- [x] Phase 6.5 — Custom avatar import
- [x] Phase 6.6 — Integration and regression validation
- [ ] Physical webcam acceptance
- [ ] Phase 7 — Live motion recording and editing (planned)
- [ ] Phase 8 — Animation export and Blender integration (planned)
- [ ] Phase 9 — Packaging and deployment (planned)

---

## Tech Stack

- **UI & State**: React 19, TypeScript, Vite, Tailwind CSS v4, Radix/Shadcn UI primitives, Zustand, Motion
- **3D Graphics**: Three.js, React Three Fiber, Drei (`RoomEnvironment` studio IBL, `OrbitControls`, `GLTFLoader`)
- **Analytics**: Recharts
- **Python backend and tracking** — Python 3.12, FastAPI, Uvicorn, OpenCV, MediaPipe Tasks, NumPy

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

## Python setup on Windows PowerShell

From the repository root, confirm that `python --version` reports Python 3.12.10. Run the following setup once.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r .\backend\requirements.txt
Copy-Item .\backend\.env.example .\backend\.env
```

Start the API with these settings and stop it with `Ctrl+C`.

```powershell
.\.venv\Scripts\python.exe -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000 --no-proxy-headers --ws websockets-sansio --ws-max-size 4096 --ws-ping-interval 10 --ws-ping-timeout 10 --env-file .\backend\.env
```

Check the endpoint in another PowerShell window. Run the tests from the repository root.

```powershell
Invoke-RestMethod http://127.0.0.1:8000/api/health | ConvertTo-Json -Depth 5
.\.venv\Scripts\python.exe -m pytest .\backend\tests
```

`GET /api/health` reports API health, local model availability, worker state, transport readiness and supported Live browser capabilities. Uvicorn logs startup, HTTP access and server errors. The command uses Uvicorn's Sans-I/O implementation and transport pings. [Uvicorn settings](https://uvicorn.dev/settings/)

### Environment configuration

Copy the root `.env.example` to the root `.env` if you need to override `VITE_API_URL`.

```env
VITE_API_URL="http://127.0.0.1:8000"
```

`MOTIONFORGE_CORS_ORIGINS` in `backend/.env` accepts a comma-separated list of loopback HTTP origins. The defaults cover `localhost` and `127.0.0.1` on ports 3000 and 5173. Add the exact local frontend origin if Vite runs on another port. The server also starts with defaults when `--env-file` is omitted.

`MOTIONFORGE_CAMERA_INDICES` defaults to `0`. Configure a comma-separated list of local indices from 0 through 15. The device endpoint reports that list without opening the camera.

## Phase 1.1 body and hand tracking CLI

<details>
<summary>Expand technical documentation, commands and verification</summary>

Download the official [Pose Landmarker models](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker#models) and [Hand Landmarker model](https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker#models) to the Git-ignored model directory. Lite is sufficient for body-only tracking. Full is optional for Quality, and the hand model is required for `--hands`. The checksums apply to the exact URLs below. The Pose Full bundle tested from Google Storage has a different digest from its model-card mirror.

```powershell
New-Item -ItemType Directory -Force -Path .\backend\models | Out-Null
$base = 'https://storage.googleapis.com/mediapipe-models'
function Get-TrackingModel($Name, $Url, $Expected) {
    $path = Join-Path '.\backend\models' $Name
    curl.exe --fail --show-error --location --retry 1 --max-time 120 --output $path $Url
    if ($LASTEXITCODE -ne 0 -or (Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash -ne $Expected) {
        throw "Download or checksum failed for $Name"
    }
}
Get-TrackingModel 'pose_landmarker_lite.task' "$base/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task" '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a'
Get-TrackingModel 'pose_landmarker_full.task' "$base/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task" '5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1'
Get-TrackingModel 'hand_landmarker.task' "$base/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task" 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1'
# Optional experimental Heavy model from the official documentation's LiteRT distribution.
# Get-TrackingModel 'pose_landmarker_heavy.task' 'https://huggingface.co/litert-community/MediaPipe-PoseLandmarker-Heavy/resolve/main/pose_landmarker_heavy.task' '64437af838a65d18e5ba7a0d39b465540069bc8aae8308de3e318aad31fcbc7b'
```

Run each command separately from the repository root. The diagnostic runs on the CPU without starting FastAPI.

```powershell
.\.venv\Scripts\python.exe -m backend.engine.cli --camera 0 --preset performance --hands
.\.venv\Scripts\python.exe -m backend.engine.cli --camera 0 --preset balanced --hands --hand-every 2 --body-size 768 --hand-size 640 --adaptive --target-fps 24
.\.venv\Scripts\python.exe -m backend.engine.cli --camera 0 --preset quality --pose-model full --hands --mirror
.\.venv\Scripts\python.exe -m backend.engine.cli --camera 0 --width 1280 --height 720
.\.venv\Scripts\python.exe -m backend.engine.cli --video 'C:\path\to\clip.mp4' --hands --hand-every 1
.\.venv\Scripts\python.exe -m backend.engine.cli --help
```

| Preset | Requested webcam size | Pose model | Body / hand inference max edge | Hand interval when enabled |
|---|---|---|---|---|
| Performance (default) | 640×480 | Lite | 640 / 480 px | Every 3 results |
| Balanced | 960×540 | Lite | 768 / 640 px | Every 2 results |
| Quality | 1280×720 | Full, with a notice if Lite is used | 1280 / 1280 px | Every result |

The CLI prints the actual driver resolution. `--width` and `--height` override the initial camera request. Preset keys restore preset dimensions and retain explicit model, inference-size, and interval options. Use `--pose-model lite`, `full`, or experimental `heavy`, or pass a custom path with the existing `--model` option. An explicitly requested missing model fails with download guidance.

`--hands` enables Hand Landmarker and `--no-hands` leaves it off, which is the default. `--hand-model` overrides the task path. `--hand-every`, `--body-size`, and `--hand-size` override preset scheduling and input caps. `--adaptive --target-fps 24` adjusts the hand interval from measured live throughput, while keeping the selected models and sizes. Video uses the configured interval. `--detection-confidence`, `--presence-confidence`, `--tracking-confidence`, and `--landmark-confidence` accept 0–1 and default to 0.5. The preview supports `--landmark-size`, `--hide-landmarks`, `--mirror`, and `--fullscreen`.

| Key | Action |
|---|---|
| L / H / B | Toggle dots, hand inference, or the cyan body overlay |
| I / C | Toggle landmark IDs or confidence indicators |
| M / F | Toggle mirrored preview or fullscreen |
| 1 / 2 / 3 | Select Performance, Balanced, or Quality |
| R | Reset tracking state |
| Q / Esc | Exit and release the camera |

The resizable view starts at the actual frame size, preserves aspect ratio, and pads with neutral gray as needed. Left hands are green and right hands orange. Confidence mode marks unreliable body points with gray rings and shows available handedness scores. The console reports a missing hand model or unsupported fullscreen. Webcam preset changes reopen capture safely. Video presets, hand toggles, and resets continue from the current file position.

### Coordinates and limitations

- Body IDs 0–32 use MediaPipe anatomical sides, including wrists 15 and 16. Each anatomical hand has IDs 0–20 in its own namespace, for up to 75 entries per frame. Wrist proximity, model handedness, and brief association history help assign hands. Skipped, missing, and rejected hands stay empty. Hand confidence is the model's handedness classification score for the whole hand. Body visibility and presence are separate model scores.
- Whole-image resizing preserves normalized x/y and the overlay projects onto the original image. Raw body world coordinates are hip-centered. Each hand's world estimates have a separate hand-centered origin. The estimates use meters. Body image depth is hip-relative and hand image depth is wrist-relative. Mirroring changes the display only. Phase 2 will convert `MEDIAPIPE_RAW` to canonical coordinates.
- Live capture keeps at most one newest waiting frame while MediaPipe works. Video is processed in decode order. When hands are scheduled, both tasks use the same captured frame and timestamp. The overlay hides unreliable connections, draws farther body connections first, and uses MediaPipe's native reacquisition. Exposure, motion blur, occlusion, and monocular depth still limit estimates. Higher resolution and heavier models carry no accuracy guarantee. Full temporal filtering belongs to Phase 3.

### Benchmarks and manual verification

Keep the camera, lighting, framing, and subject distance similar across runs. Close other camera apps. Run each command separately, then repeat with `balanced` and `quality`. To compare models, use `--pose-model lite` and `--pose-model full` at the same Quality settings.

```powershell
.\.venv\Scripts\python.exe -m backend.engine.cli --camera 0 --preset performance --no-hands --headless --warmup-frames 15 --frames 90
.\.venv\Scripts\python.exe -m backend.engine.cli --camera 0 --preset performance --hands --headless --warmup-frames 15 --frames 90
.\.venv\Scripts\python.exe -m pytest .\backend\tests
.\.venv\Scripts\python.exe -m pip check
```

The summary reports camera delivery FPS, processed FPS, dropped captures between measured results, and separate median/p95 model latencies. Processing latency starts when OpenCV delivers a frame and ends when its results are ready. It excludes sensor exposure, driver buffering before delivery, and display. CPU is measured as a percentage of one logical core and can exceed 100%. The summary retains at most 600 latency samples per metric.

Measured on Windows 11 with camera 0 and CPU inference. Each row used 15 warm-up results and 90 measured headless results. The camera delivered all three requested resolutions. Hands were seldom visible during the webcam runs. A separate public hand fixture verified two visible hands, 21 points per hand, loss, and reacquisition.

| Actual | Pose | Workload | Capture FPS | Processed FPS | Body ms p50/p95 | Hand ms p50/p95 | Processing ms p50/p95 | Dropped | CPU % of 1 core |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|
| 640×480 | Lite | Body | 29.6 | 26.3 | 11.3 / 19.9 | — | 17.7 / 30.8 | 11 | 48.0 |
| 640×480 | Lite | Body + hands every 3 | 29.5 | 23.7 | 13.7 / 21.3 | 18.7 / 26.2 | 28.3 / 52.8 | 22 | 67.1 |
| 960×540 | Lite | Body | 29.8 | 25.9 | 11.7 / 20.5 | — | 20.3 / 36.7 | 14 | 86.0 |
| 960×540 | Lite | Body + hands every 2 | 30.2 | 29.4 | 12.1 / 17.6 | 12.1 / 18.3 | 31.5 / 50.4 | 2 | 99.0 |
| 1280×720 | Lite | Body | 29.9 | 24.6 | 11.6 / 21.2 | — | 19.1 / 31.9 | 19 | 102.0 |
| 1280×720 | Lite | Body + hands every frame | 30.1 | 27.9 | 10.7 / 19.8 | 11.4 / 20.2 | 32.7 / 63.4 | 7 | 136.8 |
| 1280×720 | Full | Body | 30.2 | 29.3 | 17.7 / 25.6 | — | 26.9 / 43.3 | 2 | 139.5 |
| 1280×720 | Full | Body + hands every frame | 29.8 | 19.7 | 21.5 / 36.0 | 16.1 / 22.7 | 56.8 / 92.1 | 46 | 122.7 |

Performance met the 20–30 processed FPS target in this pass. At 720p, Full took longer per body inference, and the combined Full run dropped more captures. These short trials measure throughput and latency. Fast-motion accuracy requires separate manual testing. In a separate native-process memory check, Performance peaked at 245.8 MiB body-only and 299.7 MiB with hands enabled. Camera delivery and inference were markedly slower on that repeat, so its timing is outside the comparison table.

For an interactive check, run the Performance `--hands` command above. In a clear area, stand and walk, raise both palms, move individual fingers, open and close each hand, cross your arms, and turn sideways. Try controlled arm gestures and kicks at a comfortable speed. Step out of frame and re-enter, then verify that missing overlays clear and both anatomical colors stay the same after pressing M. Resize the window, try F, L, B, I, C, H, 1/2/3 and R, then use Q or Esc and reopen the camera to confirm release. If the camera fails to open, check Windows desktop camera access and close other camera apps before trying again.

</details>

## Phase 2 unified 3D diagnostic

<details>
<summary>Expand technical documentation, commands and verification</summary>

Install the Python requirements and download the Lite and hand tasks using the commands above. The OpenCV window shows the 2D source beside the 3D skeleton for the exact same frame. OpenCV handles the window, and existing OpenCV and NumPy dependencies draw the perspective view without a second graphics toolkit.

```powershell
.\.venv\Scripts\python.exe -m backend.engine.cli --camera 0 --preset performance --hands --view-3d
.\.venv\Scripts\python.exe -m backend.engine.cli --camera 0 --camera-backend dshow --preset balanced --hands --view-3d --calibrate
.\.venv\Scripts\python.exe -m backend.engine.cli --video 'C:\path\to\clip.mp4' --preset quality --hands --hand-every 1 --view-3d
```

In the 3D panel, drag with the left button to orbit, drag with the right button to pan, and scroll or press **+/-** to zoom. Click a visible joint to inspect its canonical position, available confidence, and geometric angles. **4/5/6/7** select front, side, rear, or perspective. **0** resets the camera. Use **B** for body visibility, **V** for 3D hand visibility, **I** for joint IDs, **C** for confidence, and **F** for fullscreen. **M** mirrors the 2D preview. The existing **1/2/3** presets, **H** hand inference, **R** tracking reset, and **Q/Esc** exit controls still apply. The diagnostic retains its latest-frame acquisition and adaptive scheduling.

### Coordinates, measurements, and calibration

- `RH_Y_UP_HIP_RELATIVE` uses +X toward image right, +Y up, and +Z toward the camera. The axes obey X × Y = Z. For a raw body point `p` and `h = (hip23 + hip24) / 2`, the canonical point is `(p.x-h.x, h.y-p.y, h.z-p.z)`. The axis conversion has determinant +1 and preserves estimated metric distances. Both confident hips are required. Raw image and world samples stay available, and unreliable joints have null canonical positions. Anatomical sides come from IDs, independently of the preview mirror.
- A raw hand point `q` gets an unscaled wrist-relative vector `r = (q.x-q0.x, q0.y-q.y, q0.z-q.z)` around that hand's raw wrist `q0`. Its canonical position is `body_wrist + s·r`, using body ID 15 or 16. Anchoring requires matching frame ID and timestamp, a valid hand wrist, and a confident canonical body wrist. The native hand scale `s=1` is preferred. An estimate replaces it only when the wrist-to-thumb, index, and little-finger spans agree within 15% and each ratio is between 0.7 and 1.4. Hand palm orientation and scale are model-derived estimates. Hands can retain local data when a body wrist cannot anchor them.
- `SkeletonFrame` stores body IDs 0–32 and separate left/right hand IDs 0–20, plus virtual hip and shoulder centers, bone directions and lengths, and estimated orientation bases. Torso and head axes use anatomical right, up, and posterior. The foot frame follows heel-to-toe and heel-to-ankle, and the ankle frame uses the lower-leg axis when the knee is reliable. Palm axes follow pinky-base to index-base, wrist to middle-finger base, and their normal. These bases are conditional on nondegenerate observations. The grid is a reference at Y = −0.9 m below the hip origin.
- Angles are unsigned interior angles in degrees between the two observed segments meeting at the joint. A straight limb is 180°. Shoulder and hip use the adjacent torso side as reference. Wrist uses the Pose Landmarker index point and ankle uses the estimated forefoot. Fingers use adjacent links in each finger chain. Missing or degenerate triplets have no estimate. These angles differ from anatomical signed rotations.
- To calibrate, face an upright camera with both shoulders, hips, wrists, knees, and ankles in view. Stand tall with feet level and arms straight at your sides, then press **N**. `--calibrate` waits for a reliable neutral frame. The console prints estimated shoulder and hip widths, torso length, arm and leg lengths, available hand proportions, and reference torso axes. Calibration records a reference at the estimated model scale. It applies no correction to later frames.

Occlusion, motion blur, monocular depth, and separate hand/body models limit the estimate. The wrist can align while the two model surfaces still disagree nearby. The skeleton clears on body loss, and hands appear only on frames with current inference and a valid anchor. The body-only browser contract still uses version 1. The proposed hand extension is documented in [the backend schema](docs/BACKEND_SCHEMA.md).

### Phase 2 benchmark commands

These commands measure 2D overlay and 3D rasterization in memory without displaying a window. Omit `--view-3d` and use `--reconstruct --headless` to isolate reconstruction. Run with `performance`, `balanced`, and `quality`, both with and without hands.

```powershell
foreach ($preset in @('performance','balanced','quality')) {
    .\.venv\Scripts\python.exe -m backend.engine.cli --camera 0 --camera-backend dshow --preset $preset --no-hands --view-3d --headless --warmup-frames 15 --frames 90
    .\.venv\Scripts\python.exe -m backend.engine.cli --camera 0 --camera-backend dshow --preset $preset --hands --view-3d --headless --warmup-frames 15 --frames 90
}
node --test tests/landmarks.test.mjs
.\.venv\Scripts\python.exe -m pytest .\backend\tests
.\.venv\Scripts\python.exe -m pip check
```

Camera delivery and processing FPS use the existing capture/result clocks. `reconstruction_ms` times the geometry stage. `render_ms` measures both panels through CPU raster completion, before window presentation. `both_hands_aligned` counts results with both hand wrists anchored to the body.

### Measured Phase 2 results

Windows 11, CPU inference on camera 0 via DirectShow. Each row has 90 measured results after 15 warm-up results and includes offscreen rendering of both panels. Memory is the native Python process's peak working set.

| Actual resolution | Pose / hands | Capture FPS | Processed FPS | Body ms p50/p95 | Hands ms p50/p95 | 3D ms p50/p95 | Render ms p50/p95 | Dropped | Peak MiB |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 640×480 | Lite / off | 24.8 | 22.4 | 32.8 / 38.3 | — | 0.3 / 0.4 | 4.9 / 6.0 | 10 | 181.4 |
| 640×480 | Lite / every 3 | 28.2 | 15.9 | 42.5 / 45.3 | 39.2 / 70.8 | 0.0 / 0.5 | 5.2 / 6.3 | 69 | 244.4 |
| 960×540 | Lite / off | 24.3 | 18.6 | 34.3 / 43.9 | — | 0.3 / 0.3 | 11.8 / 14.4 | 28 | 190.9 |
| 960×540 | Lite / every 2 | 28.5 | 13.6 | 34.0 / 44.8 | 38.1 / 47.2 | 0.3 / 0.3 | 11.5 / 15.9 | 97 | 253.5 |
| 1280×720 | Full / off | 20.2 | 13.8 | 51.0 / 59.1 | — | 0.4 / 0.5 | 15.3 / 19.2 | 41 | 211.5 |
| 1280×720 | Full / every 1 | 17.0 | 5.7 | 55.0 / 69.4 | 94.6 / 123.9 | 0.7 / 0.9 | 17.5 / 22.7 | 176 | 273.9 |

Phase 1.1 measured **26.3 / 23.7**, **25.9 / 29.4**, and **29.3 / 19.7** processed FPS for body-only / combined Performance, Balanced, and Quality Full, respectively. Phase 2's measured throughput was lower. The runs shared preset models, hand intervals, and sample length. Phase 2 used a different camera backend after automatic-mode timeouts, included rasterization, and had different camera delivery rates and subject visibility. For example, the 640×480 combined trial contained just 29 body detections in 90 results. The 3D column measures geometry on the detected poses and frame bookkeeping on empty results.

A separate prerecorded test held a [public full-body photo with both hands visible](https://dobayouyoga.com/goddess/) for every frame at 1024×956. Genuine Full pose and hand inference aligned both hands to their matching body wrists on **60/60** measured frames. It processed **6.1 FPS**, dropped **0** frames, and used **256.2 MiB** peak working set. Body inference was **51.2 / 75.1 ms**, hand inference **68.3 / 108.0 ms**, 3D reconstruction **1.2 / 1.8 ms**, and rasterization **21.8 / 30.2 ms** (median / p95). This fixture measures sustained visibility on a still subject.

</details>

## Phase 3 motion stabilization

<details>
<summary>Expand technical documentation, commands and verification</summary>

The 3D diagnostic defaults to **Balanced** smoothing, independently of the capture/pose quality preset. The camera panel shows the original 2D MediaPipe detections. In 3D, **Raw** means the original Phase 2 canonical reconstruction. **Filtered** uses the same coordinate system and frame IDs with the improved positions and recomputed bones, angles, and orientation bases. **Overlay** shows the filtered skeleton in the usual anatomical colors and the raw skeleton as thin muted lines. Select a joint to see both canonical positions and the available angle estimates.

| Smoothing preset | Body min cutoff / beta / derivative cutoff | Finger min cutoff / beta / derivative cutoff |
|---|---|---|
| Off | Original reconstruction | Original reconstruction |
| Responsive | 5 / 8 / 2 | 7 / 12 / 2 |
| Balanced | 2 / 6 / 1.5 | 3 / 14 / 2 |
| Stable | 0.8 / 3 / 1 | 1.4 / 8 / 1.4 |

[One Euro Filter](https://gery.casiez.net/1euro/) runs independently on each X, Y, and Z coordinate. For an interval `dt` in seconds, `alpha(f) = dt / (dt + 1/(2πf))`. It first smooths the measured velocity `(current - previous_raw) / dt` at the derivative cutoff, then blends position with cutoff `min_cutoff + beta × abs(filtered_velocity)`. Cutoffs are in Hz and beta converts m/s to Hz. Lower minimum cutoff gives stronger stationary smoothing. Higher beta reduces lag when a joint moves quickly and can pass more fast noise. A lower derivative cutoff slows changes in the measured speed.

Each hand filters its wrist-relative metric geometry separately, then attaches current landmarks to its stabilized anatomical wrist. Skipped hand samples are empty. A genuinely missed scheduled sample, missing wrist, tracking loss, source or preset reset, nonmonotonic time, or a gap above 350 ms clears the corresponding state. Reacquired joints start at the current observation.

`--bones` applies optional corrections to observed upper and lower arm and leg spans. Press **N** or use `--calibrate` in a neutral stance to take reference lengths from Phase 2 calibration. Without calibration, a segment needs 12 consecutive confident observations within a 12% median-relative spread before adopting a median reference. When eligible, a correction moves 60% of the difference toward its reference and is limited to 8% of the measured length each frame. It retains the observed direction and moves descendants together. Calibrated hand measurements can constrain inner finger links when the hand is anchored and its classification score is at least 0.65. OFF bypasses both filtering and bone corrections.

| Key | Stabilization action |
|---|---|
| S | Toggle smoothing and restore the last enabled preset |
| P | Cycle Off, Responsive, Balanced, and Stable |
| G | Cycle Filtered, Raw, and Overlay |
| K | Toggle bone stabilization |

Run each PowerShell example from the repository root after the Phase 2 setup.

```powershell
.\.venv\Scripts\python.exe -m backend.engine.cli --camera 0 --camera-backend dshow --preset quality --hands --view-3d
.\.venv\Scripts\python.exe -m backend.engine.cli --camera 0 --preset quality --hands --view-3d --smoothing stable --bones --calibrate --skeleton-view overlay
.\.venv\Scripts\python.exe -m backend.engine.cli --video 'C:\path\to\clip.mp4' --hands --view-3d --smoothing responsive --body-min-cutoff 4 --body-beta 8 --body-derivative-cutoff 2 --finger-min-cutoff 6 --finger-beta 12 --finger-derivative-cutoff 2
.\.venv\Scripts\python.exe -m backend.engine.cli --video 'C:\path\to\clip.mp4' --preset quality --hands --view-3d --headless --smoothing balanced --warmup-frames 10 --frames 60
.\.venv\Scripts\python.exe -m backend.tests.test_stabilization
```

Use `--no-smoothing` or `--smoothing off` for the matched baseline, and `--no-bones` to disable length corrections. `--reconstruct --headless` measures filtering without rasterizing. The JSON summary reports median/p95 acquisition or decode calls, both model calls, reconstruction, temporal filtering including geometry refresh, bone constraints, 2D overlay generation, 3D raster, and display update. `--view-3d --headless` rasterizes in memory. Display timing measures the HighGUI submission and event call, and camera read timing includes driver wait time.

For a manual check, keep the camera and pose preset fixed. Hold still, raise an arm slowly, make a controlled fast gesture, then move individual fingers. Use **G** and click a wrist, elbow, or finger to compare coordinates and angles. Try **S/P** during motion, cover one hand briefly, and step out and re-enter. Check that the hand disappears during loss and reappears at its current wrist. Toggle **K** on an accepted neutral reference and compare limbs in both views.

Strong filtering can add delay and attenuate brief peaks. Monocular estimates can still drift with occlusion, motion blur, or incorrect landmark association. Conservative constraints can leave residual length variation, and the estimated lengths are model units rather than verified physical measurements.

### Measured Phase 3 results

The seeded 33 ms synthetic sequence measures stationary noise, slow wrist motion, and fast wrist and finger gestures. Wrist and fingertip jitter are 3D RMS displacement about the mean on the stationary portion. Forearm length and elbow angle are stationary standard deviations. Lag is the whole-frame shift that minimizes slow-trajectory error against the known input motion. Enabled rows include the optional length constraints.

| Mode | Wrist jitter mm | Fingertip jitter mm | Forearm SD mm | Elbow SD ° | Slow lag ms | Fast wrist / finger span retained | Filtering + bones p50/p95 ms |
|---|---:|---:|---:|---:|---:|---:|---:|
| Raw | 9.56 | 2.51 | 7.27 | 2.15 | 0 | 100% / 100% | — |
| Responsive | 5.57 | 1.66 | 1.66 | 1.30 | 33 | 95.9% / 95.0% | 1.175 / 1.921 |
| Balanced | 4.07 | 1.29 | 1.10 | 0.92 | 33 | 93.5% / 91.9% | 1.165 / 1.911 |
| Stable | 2.62 | 0.95 | 0.65 | 0.64 | 99 | 84.7% / 79.2% | 1.160 / 1.951 |

The maximum measured hand-to-body wrist error was 0 mm in all synthetic runs. The regression tests verify first-observation recovery after joint and hand loss. Jitter reduction measures consistency. Fast span attenuation and the slow lag estimate are separate outcomes.

On the stationary public photo fixture, 60 paired Quality detections after 10 warm-up results gave 8.26 → 6.17 mm left-wrist RMS jitter and 0.0858 → 0.0402 mm left index-tip local jitter with Balanced and bones off. Forearm length SD changed from 1.55 to 1.21 mm and elbow angle SD from 0.166° to 0.141°. The maximum hand-to-body wrist error was 0 mm. These values summarize repeated real detections of a still image.

| Genuine inference run | Processed FPS | Filter p50/p95 ms | Notes |
|---|---:|---:|---|
| DirectShow webcam, Performance + Balanced | 16.2 | 0.417 / 0.607 | 16.6 delivered FPS, 2 dropped |
| Media Foundation webcam, same settings | 13.1 | 0.880 / 1.388 | 30.1 delivered FPS, 78 dropped |
| Stationary both-hand file, Performance + Balanced | 10.3 | 1.068 / 2.591 | Hands sampled every third result |
| Stationary both-hand file, Balanced capture + Balanced smoothing | 9.5 | 1.451 / 2.715 | Hands sampled every second result |
| Stationary both-hand file, Quality + Off | 6.6 | 0 / 0 | Both wrists anchored on 60/60 measured results |
| Stationary both-hand file, Quality + Balanced | 6.6 | 2.129 / 3.252 | Both wrists anchored on 60/60 measured results |
| [Moving jumping-jacks clip](https://commons.wikimedia.org/wiki/File:Jumping_Jacks-GcfADxQr0kI.webm), Performance + Balanced, bones on | 12.8 | 0.889 / 1.357 | 90 body results, 720 segment corrections, bone pass 0.116 / 0.175 ms |

The two webcam trials used identical capture and inference settings, with 15 warm-up and 60 measured results each. The hands were out of view. DirectShow and Media Foundation had different delivery rates and inference times in these samples, so the measured FPS is specific to each run. In the matched Quality file trials, body and hand inference dominated at about 52 and 66 ms median with Balanced smoothing. The static-grid cache brought isolated fixed-view rasterization from 3.120 / 3.441 ms to 2.032 / 2.235 ms p50/p95 with pixel-identical raw output. The moving clip validates body motion. The stationary two-hand fixture and synthetic finger gesture cover hand alignment and finger filtering separately.

The seven-result native window smoke test exercised **S/P/G/K**, inspection, and Escape. Display submission and event processing measured 4.40 / 21.76 ms p50/p95 in that short interactive sample.

</details>

## Phase 4 backend tracking and streaming

<details>
<summary>Expand technical documentation, commands and verification</summary>

A dedicated worker owns one camera per API process and shares capture, CPU inference, reconstruction, calibration and stabilization. Run a single Uvicorn worker. The standalone diagnostic and other camera applications can use that camera after the API reaches `IDLE`.

Download the Lite and Hand Landmarker models with the existing instructions above. Quality mode defaults to Full and needs the Full model. Re-run the requirements install to pick up the pinned WebSocket transport. Start the API using the PowerShell command in [Python setup](#python-setup-on-windows-powershell), then run this in a second PowerShell window.

```powershell
.\.venv\Scripts\python.exe -m backend.diagnostic --camera 0 --camera-backend dshow --preset performance --hands --frames 60
```

Stand fully in view with straight legs and arms resting at your sides during startup for the calibration request. Raise both hands during the remaining run. The diagnostic checks model and camera configuration, reports body/hand counts and canonical/stabilized positions, checks JPEGs and sequence numbers, changes smoothing, requests calibration and reset, then stops and reopens the camera. After it exits, run the standalone viewer to verify release.

```powershell
.\.venv\Scripts\python.exe -m backend.engine.cli --camera 0 --camera-backend dshow --preset performance --hands --view-3d
```

For individual API checks, keep the session UUID returned by start. Close the preview tab before switching camera owners.

```powershell
$tracking = Invoke-RestMethod http://127.0.0.1:8000/api/tracking/start -Method Post -ContentType application/json -Body '{"camera_backend":"dshow","hands":true,"preview":{"body_overlay":true,"hand_overlay":true}}'
Invoke-RestMethod http://127.0.0.1:8000/api/tracking/status
Start-Process "http://127.0.0.1:8000/api/capture/$($tracking.session_id)/preview"
Invoke-RestMethod http://127.0.0.1:8000/api/tracking/config -Method Patch -ContentType application/json -Body '{"smoothing":"responsive","preview":{"mirror":true}}'
Invoke-RestMethod http://127.0.0.1:8000/api/tracking/calibrate -Method Post
Invoke-RestMethod http://127.0.0.1:8000/api/tracking/metrics
Invoke-RestMethod http://127.0.0.1:8000/api/tracking/stop -Method Post
```

The worker goes from `IDLE` to `STARTING`, `RUNNING` and `STOPPING`, returning to `IDLE` after release. Failures enter `ERROR`. Identical starts return the current session and conflicting starts return HTTP 409. Change smoothing, bone stabilization, automatic calibration and preview settings during capture. Stop and start a new session for camera, model, tracking preset, hand scheduling, adaptive inference or confidence changes. Reset clears calibration and temporal state, rebuilds the model trackers and preserves the camera session and frame ordering. The [backend contract](docs/BACKEND_SCHEMA.md#phase-4-tracking) details the REST settings, pose versions, and MJPEG headers.

Keep the development server on loopback with proxy headers disabled. Tracking checks the loopback peer, Host and allowed browser origin. The server accepts allowlisted camera indices and caps combined streaming clients at eight. The local API relies on the operating system's user and camera permissions. Public deployment requires authentication, transport security and additional request limits.

### Measured Phase 4 results

The Windows DirectShow webcam negotiated 640×480 in Performance mode with Pose Lite and hand inference enabled every third frame. The camera exercises captured no person. Each API row measures 60 or more processed frames after ten startup frames. Stage times are medians of sampled API metrics.

| Consumers | Capture / processed FPS | Aggregate WS FPS | Body / hand ms | Reconstruction / smoothing ms | JSON / JPEG ms | Dropped |
|---|---:|---:|---:|---:|---:|---:|
| Standalone headless | 10.0 / 9.9 | — | 30.92 / 28.47 | 0.035 / 0.037 | — | 0 |
| API only | 10.34 / 9.92 | — | 15.35 / 11.52 | 0.017 / 0.019 | — | 0 |
| 1 WebSocket | 10.52 / 10.01 | 10.01 | 14.93 / 12.24 | 0.018 / 0.019 | 0.061 / — | 0 |
| 2 WebSockets, 2 previews | 10.54 / 9.93 | 19.87 | 15.67 / 11.92 | 0.021 / 0.022 | 0.066 / 0.952 | 0 |

The standalone sample came later, with roughly the same frame rate and higher inference times. The samples do not establish a backend inference speedup. API process CPU was 29–35% of one logical core across the three rows, versus 54% for the standalone sample.

A separate Uvicorn Sans-I/O run fed a 1024×956 prerecorded full-body fixture through the same worker. Real inference produced 33 body landmarks and 21 per hand on scheduled hand frames. Both WebSocket clients received canonical and stabilized positions. Both MJPEG clients received valid JPEGs. At 25.0 input FPS, the worker processed 21.69 FPS with nine capture drops and delivered 43.38 aggregate WebSocket messages per second. Sampled body, hand, reconstruction, smoothing, JSON and JPEG medians were 21.04, 31.46, 0.48, 0.87, 2.68 and 4.23 ms respectively. Process CPU averaged about 175% of one logical core during tracking. The Windows working set was approximately 125 MiB after stop and reopen checks. The fixture's posture correctly failed neutral calibration. Mocked neutral landmarks verify the acceptance path.

To repeat the camera comparison under a consistent lighting and pose setup, run the diagnostic sequentially with `--benchmark --websockets 0 --previews 0`, `--benchmark --websockets 1 --previews 0`, and `--benchmark --websockets 2 --previews 2`. Run the standalone command with `--reconstruct --headless --warmup-frames 10 --frames 60` in place of `--view-3d`. Camera acquisition varies with exposure and driver settings. The reported capture-to-skeleton time starts when the driver delivers a frame. Independent preview and pose transports may skip different frames.

</details>

## Phase 5 Live AI in the browser

<details>
<summary>Expand technical documentation, commands and verification</summary>

Use Python 3.12 and Node.js 22. From the repository root, install the dependencies and models using the setup sections above. Start FastAPI in one PowerShell window and Vite in another.

```powershell
.\.venv\Scripts\python.exe -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000 --no-proxy-headers --ws websockets-sansio --ws-max-size 4096 --ws-ping-interval 10 --ws-ping-timeout 10 --env-file .\backend\.env
```

```powershell
npm install
npm exec -- vite --host 127.0.0.1 --port 3000
```

Open [MotionForge AI](http://127.0.0.1:3000). The backend origin defaults to `VITE_API_URL` or `http://127.0.0.1:8000`. The Settings workspace accepts a loopback HTTP origin while capture is stopped. Add the exact Vite origin to `MOTIONFORGE_CORS_ORIGINS` if using another local port.

1. Select **Live AI**, then open **Live Capture**. Select a configured camera. In Tracking Controls, choose a preset, model and camera backend. Enable **Track hands** if the hand model is installed. Quality defaults to Full and requires its model file.
2. Select **Start Live Capture**. Check the negotiated resolution in the camera footer. Start and stop may briefly report `STARTING` or `STOPPING`. If another client owns the camera, stop it from that client. To change active camera or model options, edit the next capture settings, then confirm **Restart with settings**.
3. Change smoothing, bone stabilization, or the preview overlays from Tracking Controls. Active settings update on backend confirmation. Camera mirroring only changes the JPEG. Use **3D Skeleton** to orbit or select front, side, rear or perspective, compare canonical and stabilized geometry, and inspect body and finger IDs. Enable **Request raw model coordinates** only when inspecting the original model values.
4. For a physical calibration check, stand upright, entirely in frame, with straight legs and arms at your sides. Keep shoulders, elbows, wrists, hips, knees and ankles visible. Select **Calibrate** and check the reason or estimated measurements. Raise both hands with palms visible and check 21 landmarks in each namespace on the same observation. Briefly cover one hand, then uncover it and check that it disappears and returns on scheduled hand frames. Leave and re-enter the frame to check body loss and recovery. In **Motion Analytics**, compare valid canonical and stabilized counts and the count of frames with both hands.
5. Navigate between Live Capture, 3D Skeleton and Motion Analytics. The session remains active and shares one v2 WebSocket. The MJPEG request belongs to the mounted camera viewport. Select **Stop Capture**, wait for `IDLE`, then start again or return to **Preview Mode**. Closing a tab attempts to stop its own session. If abrupt tab, network or browser termination prevents cleanup, stop the session from the local API or restart the backend.

Live charts use a rolling 60-sample buffer in memory. Backend capture and processed FPS, browser WebSocket receive FPS, and visible Three.js render FPS are distinct. Capture-to-skeleton timing starts when the camera driver delivers the frame. MJPEG and pose frames can be dropped independently. Tracking loss clears geometry and Live poses are not stored or replaced by demo motion. Browser Preview may still use its opt-in camera.

The local API keeps its loopback, camera allowlist, origin and stream limits. Remote deployment requires authentication and transport security. Phase 6 implements avatar retargeting in Avatar Mode. Live face tracking, recording, library persistence, video upload and exports remain unavailable. [API and wire contract](docs/BACKEND_SCHEMA.md)

### Measured Phase 5 results

Short Windows smoke runs used the same 1024×956, 25 FPS prerecorded input for backend-only and browser-connected runs. The browser ran in automated Edge with software WebGL, one v2 client and one MJPEG preview. All three presets produced an observation with 33 valid canonical body landmarks and both sets of 21 wrist-anchored hand landmarks. These measurements include the contention of software WebGL on the CPU.

| Preset | Backend only FPS | With browser processed FPS | Browser receive FPS | Browser render FPS | Camera drops during browser run |
|---|---:|---:|---:|---:|---:|
| Performance | 17.65 | 3.99 | 4.26 | 4.22 | 107 |
| Balanced | 16.51 | 4.47 | 3.88 | 3.85 | 115 |
| Quality | 10.63 | 3.76 | 3.77 | 3.71 | 128 |

Latest sampled browser-connected stages across the three runs were 186–208 ms for body inference, 42–47 ms for hands, 0.42–0.84 ms for reconstruction, 1.15–1.97 ms for smoothing, 2.54–3.42 ms for JSON, and 2.68–4.79 ms for JPEG. The sampled browser body-buffer update was at most 0.10 ms at the timer's resolution. Backend CPU was 45–55% of one logical core. Backend working set was 275–289 MiB, and browser JavaScript heap was 60–81 MiB. These are short samples from software-rendered automation. GPU throughput and sensor-to-display latency were not measured.

The physical webcam delivered MJPEG at 640×480 in Performance with 3.37 processed FPS over 23 frames in the software browser run. Balanced and Quality initially reported camera-unavailable errors. Both worked in the standalone diagnostic, then in a Direct3D browser retry over 8–9 frames. Balanced negotiated 960×540 at 11.55 processed FPS with five body detections and one drop. Quality negotiated 1280×720 at 12.81 processed FPS with zero body detections and zero drops. Both released the camera when stopped. The short webcam tests did not establish throughput with a fully visible person and both hands.

The separate user-reported Phase 4 Quality diagnostic reached 26.19 processed FPS at 1280×720 with 300/300 frames detecting a body, 17 drops and 35.678 ms capture-to-skeleton processing. Each hand individually reached 21 landmarks. That diagnostic did not establish simultaneous valid full-body and two-hand throughput. The Phase 5 prerecorded fixture exercised simultaneous reconstruction and calibration rejection. Mocked neutral-pose tests exercised successful calibration.

</details>

## Phase 5.1 Live latency

<details>
<summary>Expand technical documentation, commands and verification</summary>

The camera and each stream subscriber have one waiting slot. An incoming frame replaces the waiting frame when a consumer falls behind. The worker drops camera frames that have waited more than 250 ms and skips transport packets over 500 ms old. These ages start when the camera driver delivers the frame.

One background encoder serves all MJPEG viewers. Clean preview frames come directly from capture at the configured preview rate. With either overlay enabled, each JPEG uses its matching inference frame. The encoder keeps one job in flight and never builds a waiting JPEG queue. The browser negotiates compact v2 through health and requests raw coordinates separately for joint inspection. Full v1 and v2 are still available.

Performance uses the existing Lite model and a nominal 640×480 camera input. With adaptive inference enabled, sustained processing pressure can step the body input long edge from 640 to 608 or 576 pixels. The hand scheduler limits additional skipping to aim for four passes per second when the processed rate and configured interval permit. Confidence loss restores the nominal body size. A brief hand observation gap can preserve the filter state for 220 ms if the body wrist remains valid. Missing hands stay hidden. Quality retains its Full model, 1280×720 default input, and existing hand cadence and stabilization behavior. Confirm **Restart with settings** to switch presets while the app stays open.

Live Motion Analytics shows camera, inference, WebSocket, and visible render FPS, body input size, queue depth, capture drops, stream replacements, inference and delivery timing, CPU usage, and mean body landmark confidence. Capture delivery to skeleton, JPEG readiness, and WebSocket send are server-side intervals. Sensor exposure, browser presentation, and GPU utilization are outside these measurements. The Windows app keeps MediaPipe CPU inference. [MediaPipe Python delegate support](https://developers.google.com/edge/api/mediapipe/python/mp/tasks/BaseOptions)

### Phase 5.1 matched-input benchmark

Windows smoke test with a paced 30 FPS full-body fixture, hands enabled, and one compact pose client and one annotated MJPEG client after the change. Baseline used the full v2 pose stream. Each preset used the same input pixels and model before and after, with adaptive inference off. Stage times are medians unless p95 is shown.

| Preset and input | Processed FPS before → after | Capture-to-skeleton median / p95 ms before → after | JSON median ms before → after | Median pose bytes before → after | Capture drops before → after |
|---|---:|---:|---:|---:|---:|
| Performance, 640×480 | 13.12 → 13.60 | 69.70 / 156.18 → 68.03 / 153.72 | 2.76 → 1.28 | 25,713 → 19,387 | 139 → 131 |
| Quality, 1280×720 | 6.47 → 7.12 | 157.91 / 219.35 → 153.62 / 209.97 | 3.57 → 1.83 | 36,891 → 30,566 | 186 → 179 |

The measured interval was eight seconds per run after warm-up. An earlier post-change run reached 13.62 and 7.11 processed FPS, respectively. Body and hand inference remained the largest costs. Final median body / hand inference was 36.45 / 72.10 ms in Performance and 52.97 / 74.14 ms in Quality. Process CPU increased from about 107% to 122% of one logical core in Performance and from 108% to 114% in Quality. Both presets reached 33 valid canonical body landmarks. The Performance sample contained simultaneous hand detections. The padded Quality fixture did not produce simultaneous hand detections in either run. A one-thread OpenCV trial improved Performance’s short sample and worsened Quality’s timing, so the app retains OpenCV’s existing thread setting.

In a separate 90-second adaptive Performance run, the camera queue stayed at 0–1 waiting frames and the sampled stream queue stayed at zero. The browser-compatible socket received 1,415 ordered poses, including 425 with both hands. The observed body input long edge reached 608 pixels and hand sampling stayed every third processed frame. The test process working set moved from 262.0 to 266.6 MiB and fell to 125.7 MiB after stop. Capture-to-JPEG readiness samples were 43–143 ms with overlays and 2.1–8.5 ms with clean preview, which draws directly from the captured frames. These are stage timings from the same session with a configuration change, without a display latency measurement.

The automated Edge check used Intel UHD graphics. A short fixture sample measured 5.76 received FPS and 6.97 render FPS during demand-driven rendering. It verified both 21-joint hands in Quality on the original fixture, blackout recovery, compact and raw streams, preset restart, and a return to Preview. Short physical DirectShow checks negotiated 640×480, 960×540, and 1280×720 in the browser at 14.42, 14.08, and 6.87 processed FPS respectively. Each ran for 8–9 processed frames before the snapshot. All three stopped cleanly. The webcam samples produced body detections without hands and do not establish full-motion performance on the RTX 2050.

```powershell
.\.venv\Scripts\python.exe -m pytest backend/tests -q -W error
.\.venv\Scripts\python.exe -m pip check
node --test tests/landmarks.test.mjs tests/live-tracking.test.mjs
npm run lint
npm run build
```

Use the Phase 5 startup commands above. In **Live Capture**, switch between Performance and Quality with **Restart with settings**. Toggle both camera overlays off for a clean feed, then back on to check matching landmark overlays. Open **Motion Analytics** and check the queue and latency readings. Leave the frame, re-enter, and stop capture to verify recovery and release.

</details>

## Phase 6.1 Avatar Mode

<details>
<summary>Expand technical documentation, commands and verification</summary>

Choose **Avatar Mode** in the top bar to open the bundled Quaternius Superhero Male rig. The studio uses the asset's neutral rest pose. Use the camera view selector or drag to orbit, zoom or pan. **Reset Camera** restores the perspective view. **Rig Overlay** draws the skin's actual bone hierarchy. Select a mapped body bone to inspect its rig joint, actual parent, source landmark anchor, and parent-local rest rotation. **Exit Avatar Mode** returns to the existing Avatar Studio view and keeps the current capture session.

The asset is a 2 MB skinned GLB licensed under CC0 1.0. It has 65 skin joints and maps all 21 body roles, including the pelvis, spine, chest, neck, head, clavicles, arm segments, wrists, leg segments, feet and toes. The map uses anatomical MediaPipe IDs. Pelvis and shoulder centers average IDs 23/24 and 11/12 respectively. Spine and chest anchors interpolate one third and two thirds of the way between those centers. Missing endpoints yield unavailable anchors. [Asset source and license](src/assets/avatars/SOURCE.md)

At load, the studio captures each mapped joint's rest translation and parent-local quaternion in xyzw order. It checks actual skin membership and ancestry, including intervening bones. The rig reference uses pelvis as the origin, anatomical right-to-left hips for the lateral axis, pelvis-to-neck for up, and lateral × up for forward. The orthonormal right-handed basis gives a proper rotation from `RH_Y_UP_HIP_RELATIVE` into the rig. Apply it to a canonical meter-space point and add the rig pelvis position. Preview mirroring never enters this conversion. Grounding and scaling the displayed model to 1.8 m are viewport transforms.

</details>

## Phase 6.2 Live body retargeting

<details>
<summary>Expand technical documentation, commands and verification</summary>

Start the backend and Vite with the Phase 5 commands above. In **Live AI**, start capture with any tracking preset, then open **Avatar Mode**. Step back until your whole body is visible, face the camera, keep your legs straight and relax your arms at your sides. Click **Calibrate**, then **Start Retargeting**. This performer reference is separate from backend bone-length calibration. It applies to the current capture session.

Raise each arm in turn, bend both elbows, squat, and lift each leg. Turn on **Rig Overlay** and select a limb to inspect its hierarchy while it moves. Briefly hide a limb or step out of frame, then return. Weak observations hold briefly and blend toward rest. **Reset Pose** stops avatar motion and restores the rest pose while keeping calibration for the active session. Exit and reopen Avatar Mode to check that Live Capture keeps running. Reopening the viewport requires avatar calibration again.

The viewer uses stabilized body points when available and converts anatomical directions into parent-local quaternions using the bundled rig's rest transforms. Segment swing provides the wrist fallback and drives limbs when Limb IK is disabled. Toes follow their feet.

</details>

## Phase 6.3 Live hand retargeting

<details>
<summary>Expand technical documentation, commands and verification</summary>

Enable hand tracking in Live Capture and leave **Hand Retargeting** enabled in Avatar Mode. During **Calibrate**, stand in the same neutral body pose with both hands open at your sides, palms facing the camera and fingers visible. Each hand calibrates independently. Check the Left and Right readiness labels and recalibrate if a hand is missing. Body retargeting remains available with either hand uncalibrated.

Select **Start Retargeting**. Try an open palm, fist, index point, peace sign, thumbs up, isolated finger bends and wrist turns. Use different gestures on both hands, briefly hide one hand, and bring it back. Turn on **Rig Overlay** and select a finger bone in the inspector. Toggle **Hand Retargeting** off to return the fingers to rest while body retargeting continues.

The rig maps three rotating segments per digit across both hands, with the ten leaf bones used as fingertip endpoints. Each wrist uses the reconstructed palm orientation when reliable. Parent-local finger bend and spread are measured relative to the open-hand reference and limited before interpolation. A missing or weak hand briefly holds its finger rotations, then eases to rest. Occlusion, depth error and sparsely sampled hands can reduce fidelity. Thumb opposition and axial roll are approximate.

</details>

## Phase 6.4 Avatar motion stabilization

<details>
<summary>Expand technical documentation, commands and verification</summary>

Start Live Capture with a stationary camera and calibrate in Avatar Mode while standing on level ground, with hips, shoulders and feet visible. **Limb IK**, **Root Motion** and **Foot Locking** are independently configurable. Foot Locking requires Limb IK. The two-bone solver uses the avatar's fixed segment lengths, limits elbow and knee bend, and clamps unreachable targets.

Compare the controls while reaching and bending your elbows, squatting with both feet planted, lifting one leg, side-stepping and making a small jump where safe. Use **Rig Overlay** to check elbow and knee directions. Briefly leave the frame and re-enter to check recovery. Try a hand gesture while moving to check that the hand stays attached. Toggle **Foot Locking** off and compare foot drift during the same squat.

Root Motion estimates bounded lateral and vertical travel from the calibrated image-space pelvis and body span. Camera motion, perspective and changes in depth can affect this estimate. It does not estimate absolute room position or forward travel. Foot Locking estimates contact near the calibrated level plane and releases on motion, reach limits or low confidence. Sloped surfaces and deliberate low sliding are outside the level-ground model.

</details>

## Phase 6.5 Custom avatar import

<details>
<summary>Expand technical documentation, commands and verification</summary>

Use **Import Avatar** in Avatar Studio or drag one avatar file onto the import area in Preview or the Avatar Mode viewport. The file stays in the browser. Use a glTF 2.0 **GLB** or **GLTF** with embedded buffers and PNG or JPEG textures. The limits are 32 MiB per file, 250,000 rendered vertices, 2,048 pixels per texture dimension and 16 megapixels across images. Apply mirrored or nonuniform armature scales before export so the joint transforms use positive uniform scales.

The mapping panel reports coverage out of 21 body roles and 30 finger roles. Hips, spine and both arm and leg chains are required for full-body retargeting. Chest, neck, head, clavicles, toes and fingers are optional. Mixamo names and Blender-style side suffixes are recognized. To correct a mapping, select a role under **Mapped bone**, then choose an available **Assign skin bone** entry. Incompatible ancestry and duplicate bindings cannot drive the rig. A rig missing optional finger chains still supports body motion.

The studio frames and orients the custom model from its mapped rest skeleton. A-poses and T-poses use their original geometry, materials and bone lengths. After import, a mapping edit, or **Reset to Default Avatar**, click **Calibrate** again before starting retargeting. An active Live session stays open while the avatar changes. Imports stay in the current Avatar Mode visit. Embedded animation clips and compressed mesh or texture extensions are outside this phase.

</details>

## Phase 6 final acceptance

<details>
<summary>Expand technical documentation, commands and verification</summary>

Avatar Mode shares the Live capture session across Performance, Balanced and Quality. It retargets the body, wrists and mapped fingers, with optional limb IK, camera-relative pelvis motion and level-ground foot locking. Use the bundled Quaternius avatar or a weighted humanoid in A-pose or T-pose with a compatible skeleton and positive uniform scale. Imports support embedded GLB or GLTF, up to 32 MiB, 250,000 vertices and PNG or JPEG textures up to 2048 × 2048 and 16 megapixels total.

Run this checklist with a physical webcam, a stationary camera and a clear, level area:

1. Start Live Capture with **Track hands** on. Open **Avatar Mode** and confirm the existing session stays active. Face the camera in a neutral stance with straight legs, arms at your sides, and both palms open and visible. Click **Calibrate**, check both hand readiness labels, then click **Start Retargeting**.
2. Raise each arm, bend your elbows, turn your wrists and make different finger gestures with each hand. Squat with both feet planted, lift one leg and take a sideways step. Compare Foot Locking on and off. With the rig overlay visible, check elbow and knee direction and whether the planted foot releases when you step.
3. Hide one hand, then step out of frame and return. Check that missing joints blend toward rest and motion recovers. Disconnect and reconnect the webcam. Confirm the failed capture clears and that a new capture can start after reconnecting.
4. Import a supported GLB or GLTF, correct a missing mapping if needed, and confirm you must recalibrate. Repeat after **Reset to Default Avatar**. A rejected file should leave the current rig and calibration usable.
5. Restart capture with each processing preset through **Restart with settings**. Confirm capture uses the new preset, the old session ends, and a fresh avatar calibration works. Stop capture, then return to Preview Mode.

Webcam occlusion and monocular depth error can affect limb placement and hand visibility. Root translation is a bounded image-space estimate with no forward travel or absolute room position. Foot locking assumes level ground and can release during rapid or uncertain motion. Imports are local to the current Avatar Mode visit. The prerecorded integration check and scripted calibration fixtures do not replace the physical checklist.

In the headless Edge acceptance run with prerecorded input and genuine backend inference, the backend reported 11.70, 11.37 and 7.11 processed FPS in Performance, Balanced and Quality. Each snapshot showed one pose socket, one queued capture frame and zero queued stream frames. Two successive model swaps returned to the same observed WebGL counts of 52 buffers and 20 textures. These are short fixture observations, with no physical camera, RTX 2050 throughput or sensor-to-display latency measurement.

</details>

## Operating Modes

1. **Preview Mode**
   - Works standalone with zero backend dependency.
   - Provides 7 deterministic articulated 3D motion sequences (`Idle`, `Walking`, `Running`, `Dancing`, `Squatting`, `Martial Arts`, `Arm Gestures`).
   - Supports optional browser webcam preview only when explicitly enabled by the user (does not claim AI tracking).
   - Persists Preview recordings and export history locally in IndexedDB.
2. **Live AI Mode**
   - Shows the connection status of the Python API and enables features only when the API advertises their capability.
   - Live AI uses the local Python worker for camera capture, body and fingers, reconstruction, stabilization, calibration, and runtime analytics.

## Current Limitations & Future Backend Features

- **BVH, GLB, and FBX Exports**: Disabled in the UI until the Python backend `/api/exports` and optional Blender exporter pipeline are connected. Valid **JSON** and **CSV** exports work natively in the browser.
- **Hands and face**. Live AI supports finger landmarks from the Python Hand Landmarker. Preview hand curl and face blendshapes come from demonstration fixtures.

## Architecture notes

- Phase 0 introduced the FastAPI shell and health check. Phase 4 adds the managed engine and transport routes.
- The technical requirements show the frontend under `frontend/` on port 5173. The existing Vite app occupies the repository root and starts on port 3000.
- The frontend renders the coordinates and estimated angles supplied by the Python worker. Frontend playback smoothing applies to recorded or demonstration motion. Preview uses local motion fixtures and browser JSON/CSV exports.
- The frontend validates sparse pose arrays and looks up landmarks by ID, including both hips.

## Project Documentation

Authoritative architecture, product, and backend contract documents are preserved under `docs/`:

- `docs/BACKEND_SCHEMA.md`
- `docs/PRD.md`
- `docs/TRD.md`
- `docs/UI_UX.md`
- `docs/WORKFLOW.md`
- `docs/IMPLEMENTATION_PLAN.md`

## Credits

Developed by **[Nahush Thale](https://github.com/Navdii55)**.

Bundled avatar: [Quaternius Superhero Male](https://quaternius.com/packs/universalbasecharacters), CC0 1.0. See [asset provenance](src/assets/avatars/SOURCE.md). The avatar license does not establish a license for the entire repository.

<div align="center">

**Your Movement. Digital Reality.**

[Back to top](#motionforge-ai) • [GitHub repository](https://github.com/Navdii55/MotionForge-AI)

</div>
