# MotionForge AI — System Workflow

## Live capture
1. User selects Live; client checks GET /api/health. If offline, show disconnected state and retry; do not switch modes automatically.
2. Select camera and start session. Backend acquires camera exclusively; return session ID or actionable error.
3. Capture and timestamp frames, run MediaPipe, validate image and world landmarks, and reconstruct and stabilize the body and anatomically anchored hands in Python.
4. Share a v2 WebSocket across workspaces and open MJPEG while the camera viewport is visible. Three.js draws valid coordinates, with canonical and stabilized views. A stale stream clears geometry.
5. Calibrate neutral pose with sufficient visible joints. A rejected observation reports the backend reason and preserves any previous reference.
6. Stop capture, close the transports and wait for camera release. Recording and avatar retargeting belong to later phases.

## Uploaded video
Select file → validate size/format/decode → create processing job → process ordered frames with source timestamps → report progress/cancel → save recording → open editor. Failure cleans temporary files. No synthetic pose on decode failure.

## Preview mode
Explicit Preview selection → load deterministic sample motion → render actual 3D rig → exercise timeline and controls. Label all sample metrics and exports as demo. No live inference claim. Preview does not require backend or camera. Stop active live session before switching.

## Retargeting
Canonical skeleton → avatar bone mapping → rest pose correction → parent-local quaternion calculation → optional IK → rig pose → render. Unsupported bones remain in rest pose; missing mapping is visible. Preserve anatomical handedness; display mirror is independent.

## Editing/export
Open recording → scrub/play/loop → non-destructive trim and smoothing settings → save revision → select export format → validate → generate file → download. JSON retains timestamps and coordinate metadata; BVH resamples to fixed frame interval and includes hierarchy/rotation order. GLB/FBX require compatible rig and optional Blender. Verify exports by reimport.

## Failure states
Camera denied/busy/disconnected; no person; low confidence; stale WebSocket; backend offline; invalid rig; unsupported video; storage full; export failed. Each has clear status, retry or cancel, and no fabricated success. On shutdown release resources and mark incomplete recordings recoverable or failed.
