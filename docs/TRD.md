# MotionForge AI — Technical Requirements
Version 0.1 | Proposed baseline

## Stack
Frontend: Node.js 22 LTS, npm, React, TypeScript, Vite, Tailwind CSS, shadcn/ui, Three.js, React Three Fiber, Drei, Zustand, Motion, Recharts, Lucide. Backend: Python 3.12 (verify wheels before pinning), FastAPI, Uvicorn, Pydantic, OpenCV, MediaPipe Tasks, NumPy, SciPy, SQLAlchemy, SQLite. Tests: pytest, Vitest, Playwright. Optional: PyTorch/CUDA, MotionBERT, Blender Python API. Flutter only for later mobile release.

## Architecture
Browser UI on localhost:5173 → REST and WebSocket → FastAPI on 127.0.0.1:8000 → capture worker → pose inference → normalization/filtering → skeleton/retargeting → recording/export. Vite proxy or explicit localhost CORS. Node is frontend tooling, not a second backend. Use one local Python-owned camera in Live v1; browser must not simultaneously open that camera. Stream annotated JPEG preview via separate MJPEG endpoint; pose packets via WebSocket. Preview uses local fixtures only. Smartphone input deferred.

## AI pipeline
Use MediaPipe Pose Landmarker Lite initially; 33 image and world landmarks. Convert OpenCV BGR to RGB. Use monotonic timestamps, video mode for sequential processing, bounded latest-frame queue for live capture; offline video processes frames in order. Keep raw and filtered landmarks distinct. Convert coordinate conventions explicitly: canonical right-handed Y-up, meters where estimated, hip-relative origin; document transform and test left/right. World landmarks are estimated, not calibrated global translation. Keep mirror display separate from anatomical labels.

Filter with confidence gating and One Euro filter using actual delta time. Mark missing joints invalid; hold briefly then fade/mark lost. Reset filters on source change. Derive bone directions, parent-local quaternions (xyzw), rest-pose offsets and stable twist using secondary axes. Normalize quaternions and enforce sign continuity. Use fixed rig lengths and optional IK; do not promise exact feet/root translation. Hand and face tasks added independently; 21 landmarks per hand, supported face blendshapes. MotionBERT optional offline refinement after benchmark and license review.

Phase 1.1 adds a local OpenCV diagnostic with a one-frame webcam handoff, one pending pose result, and optional Hand Landmarker inference sampled on the same frame and timestamp. Reliable body wrist proximity, model handedness, and recent association help resolve anatomical sides. Skipped and missing hands stay empty. Presets change input size, scheduling, or the selected pose model explicitly. Preview mirroring occurs after inference. Phase 2 handles canonical coordinates, and Phase 3 owns temporal filtering.

Phase 2 reconstructs `RH_Y_UP_HIP_RELATIVE` in Python. The camera-aligned axes are +X image right, +Y up, and +Z toward the camera. For raw body point `p` and hip midpoint `h`, `p_c = diag(1,-1,-1) · (p-h)`. This is a proper rotation with determinant +1. Coordinates retain the model's estimated meter scale. Invalid hips leave the canonical body origin unavailable. For a matched hand point `q`, raw wrist `q0`, canonical body wrist `w`, and scale `s`, `q_c = w + s · diag(1,-1,-1) · (q-q0)`. Keep the original image and world coordinates in each namespace. The neutral reference estimates proportions and torso axes from a well-observed frame. OpenCV and NumPy render the local diagnostic on the existing latest-frame pipeline.

## Performance and security
Single inference worker, bounded queues, drop stale live frames, limit WebSocket send rate, release camera on stop/error/shutdown. Track capture/inference/render FPS separately and latency with defined clocks. CPU first; benchmark optional CUDA models on 4 GB VRAM. Limit uploads by size/type/duration; validate decoded media, sanitize names, use generated IDs and safe paths. Bind localhost only, validate Origin for WebSocket, restrict CORS, avoid logging raw frames. No secrets in Vite variables. No public deployment without auth and transport security.

## Repository
backend/app/{api,core,schemas,services,database}; backend/engine/{capture,tracking,pose,motion,retargeting,recording,analytics,exporters}; backend/tests; frontend/src/{pages,components,studio,three,hooks,services,stores,types}; assets/avatars; data/recordings; data/exports; docs; scripts. Gitignore model weights, data, secrets and environments. Record model/asset licenses and checksums. Pin tested dependencies; provide PowerShell setup/start/stop.
