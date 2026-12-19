# MotionForge AI — Product Requirements
Version 0.1 | Proposed baseline

## Product
Your Movement. Digital Reality. A local-first, desktop browser studio that captures a single person's motion from ordinary RGB video and retargets it to a rigged 3D avatar. Target users: independent animators, students, game developers and creators. No specialized sensors required.

## Scope and priorities
| Priority | Capability | Acceptance |
|---|---|---|
| P0 | Webcam and uploaded video | Start/stop, permission errors, no-person state, timestamps |
| P0 | Body pose and 3D skeleton | 33 landmarks, confidence-aware rendering, correct handedness |
| P0 | Live/Preview modes | Preview explicitly labeled; Live never silently substitutes sample data |
| P0 | Avatar retargeting | One bundled licensed humanoid, rest-pose calibration, basic limb motion |
| P0 | Recording and playback | Save, reopen, scrub, trim, loop, speed control |
| P0 | JSON and BVH export | Valid files, BVH replay verified in Blender |
| P1 | Hands and face | Finger articulation and supported blendshapes |
| P1 | Analytics | Measured FPS, joint angles, velocity, confidence |
| P1 | GLB/FBX | Animated rig export; FBX via optional Blender |
| P2 | MotionBERT, mobile, multi-camera | Evaluate after baseline; not required for MVP |

## User journey
Open studio → select mode/source → calibrate neutral pose → capture → inspect skeleton/avatar → record → edit → save → export. A returning user can reopen a local recording. Settings control source, smoothing, mirror display and theme.

## Nonfunctional requirements
Windows 11; i5-12450HX, 12 GB RAM, RTX 2050 4 GB target. CPU baseline; target 20–30 pose FPS at 720p input and under 150 ms end-to-end latency, not guarantees. Measure actual throughput and latency separately. Local inference after model assets are installed. No mandatory accounts, cloud, paid APIs, Docker or Node backend. Camera starts only on explicit action; stop releases resources. No raw video persistence by default. Delete recordings and associated files on request.

## Out of scope
Exact metric global position, medical-grade biomechanics, multi-person capture, guaranteed occlusion recovery, arbitrary rig compatibility and production mobile app in v1.

## Release gates
Live capture never uses fixtures; camera disconnect recovers; no-person state is visible; saved motion survives restart; export round-trip passes; UI controls are functional or explicitly unavailable. Report known limitations and measured benchmarks.
