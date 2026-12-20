# MotionForge AI

**Your Movement. Digital Reality.**

MotionForge AI is a markerless motion capture and 3D character animation studio. The React, TypeScript, and Three.js frontend includes deterministic Preview sequences, an articulated 21-bone humanoid rig, a 33-landmark skeleton inspector, a timeline editor, analytics, and local library persistence. The Python backend provides the health endpoint and a standalone CPU diagnostic for body and finger tracking with unified 3D reconstruction.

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

## Phase 1.1 body and hand tracking CLI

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

## Phase 2 unified 3D diagnostic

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

## Operating Modes

1. **Preview Mode**
   - Works standalone with zero backend dependency.
   - Provides 7 deterministic articulated 3D motion sequences (`Idle`, `Walking`, `Running`, `Dancing`, `Squatting`, `Martial Arts`, `Arm Gestures`).
   - Supports optional browser webcam preview only when explicitly enabled by the user (does not claim AI tracking).
   - Persists Preview recordings and export history locally in IndexedDB.
2. **Live AI Mode**
   - Shows the connection status of the Python API and enables features only when the API advertises their capability.
   - Phase 1.1 body and hand tracking runs through the standalone CLI. Browser device discovery, Live capture, upload, calibration, recordings, and export capabilities remain unavailable.

## Current Limitations & Future Backend Features

- **BVH, GLB, and FBX Exports**: Disabled in the UI until the Python backend `/api/exports` and optional Blender exporter pipeline are connected. Valid **JSON** and **CSV** exports work natively in the browser.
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
