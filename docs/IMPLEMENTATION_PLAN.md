# MotionForge AI — Implementation Plan

Each phase requires tests, a concise change summary, actual results and user approval before advancing. Use incremental Codex prompts; read docs first, preserve approved UI, avoid unrelated refactors. Estimates are provisional (roughly 6–10 weeks, potentially longer for retargeting).

| Phase | Work | Exit gate |
|---|---|---|
| 0 | Approve docs; scaffold repo; verify Python/Node and camera; generate AI Studio frontend | Docs approved, frontend builds, preview clearly labeled, environment checks pass |
| 1 | Python capture and MediaPipe body tracking | Webcam and video work, 33 landmarks, no-person handling, camera release tests |
| 1.1 | Enhance the standalone CPU diagnostic with confidence-aware body overlays, two-hand tracking, tracking presets and latest-frame acquisition | Genuine webcam and hand inference, measured body-only and combined throughput, synchronized frame IDs, and clean resource release |
| 2 | Canonical body and wrist-aligned hand skeletons, geometric angles, neutral reference, local 3D diagnostic | Axis/handedness and scale tests, synchronized orbit viewer, sparse/reordered ID checks, real body-only and combined benchmarks |
| 3 | One Euro smoothing, optional bone-length stabilization, and raw/filtered diagnostic | Reset, anatomical wrist-anchor, and preset tests, with measured jitter, lag, and stage timing |
| 4 | FastAPI tracking session, shared camera worker, versioned WebSocket poses and MJPEG diagnostic | API contract tests, bounded queues, genuine inference and multi-client transport checks, disconnect, shutdown and camera release |
| 5 | Connect the approved frontend to the shared Python camera session and v2 pose stream | Live MJPEG, body and finger geometry, stabilization, calibration and analytics, with Preview isolation and camera release checked |
| 5.1 | Separate preview encoding from inference and reduce Live transport/rendering overhead | Matched-input latency benchmarks, bounded queues under load, preset switching, tracking recovery and camera cleanup |
| 6.1 | Avatar foundation | One licensed skinned rig, verified body mapping, rest reference and studio inspection |
| 6.2 | Avatar retargeting | Calibrated arms, squats and kicks replay with consistent anatomical sides |
| 7 | Integrate hand tracking and add face tracking | Canonical finger mapping and supported face blendshapes, independent toggles and confidence |
| 8 | Recording/library/editor | Save/reopen, timestamp playback, trim/loop, restart persistence |
| 9 | Export | JSON schema validation, BVH Blender round-trip; GLB/FBX optional until verified |
| 10 | Analytics and optional MotionBERT | Correct synthetic joint angles, measured performance; compare advanced model before adoption |
| 11 | Release | Regression suite, install scripts, README, licenses, demo, measured benchmarks |

## Test strategy
Unit: coordinate transforms, filter reset, quaternion normalization, joint angles, file path validation. Integration: camera mock, real sample video, API lifecycle, WebSocket stale handling, recording recovery, export validation. Frontend: mode switching, timeline controls, error states, keyboard navigation, responsive layout. Manual hardware: stationary pose, arm raises, squat, walking in place, controlled kicks, occlusion, camera unplug, repeated start/stop. Report median and p95 inference and latency, FPS and memory; distinguish measured from target.

## Phase 0 deliverables
Six docs, AI Studio prompt, approved UI prototype, lockfiles, environment notes. No fake backend. Phase 1 begins only after approval. Use Node 22 and Python 3.12 subject to compatibility; no Docker/cloud/auth initially. Keep optional model downloads out of Git and document provenance. Mobile and multi-camera are separate future milestones.
