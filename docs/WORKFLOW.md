# MotionForge AI — System Workflow

## Live capture
1. User selects Live; client checks GET /api/health. If offline, show disconnected state and retry; do not switch modes automatically.
2. Select camera and start session. Backend acquires camera exclusively; return session ID or actionable error.
3. Capture and timestamp frames, run MediaPipe, validate image and world landmarks, and reconstruct and stabilize the body and anatomically anchored hands in Python.
4. Share a v2 WebSocket across workspaces and open MJPEG while the camera viewport is visible. Three.js draws valid coordinates, with canonical and stabilized views. A stale stream clears geometry.
5. Calibrate neutral pose with sufficient visible joints. A rejected observation reports the backend reason and preserves any previous reference.
6. Stop capture, close the transports and wait for camera release.

## Uploaded video
Select file → validate size/format/decode → create processing job → process ordered frames with source timestamps → report progress/cancel → save recording → open editor. Failure cleans temporary files. No synthetic pose on decode failure.

## Preview mode
Explicit Preview selection → load deterministic sample motion → render actual 3D rig → exercise timeline and controls. Label all sample metrics and exports as demo. No live inference claim. Preview does not require backend or camera. Stop active live session before switching.

## Retargeting

Import a weighted humanoid GLB or self-contained GLTF locally in Avatar Studio. Review required and optional mapping coverage and resolve missing or incorrect roles in the inspector. An avatar switch or mapping edit clears performer calibration while the shared Live session continues. A compatible body rig can be used with partial or absent finger mapping. Reset restores the bundled Quaternius avatar.
In Avatar Mode, capture a clear neutral performer reference for the active Live session. With hand tracking enabled, leave both hands open in the same calibration pose. The viewport reads canonical or stabilized body and hand points from the shared stream and uses the anatomical hand namespaces. A reliable calibrated palm drives each wrist; otherwise the body landmarks provide the wrist aim. The 30 mapped finger joints use bounded parent-local rotations relative to the neutral hand. Optional two-bone IK preserves segment lengths. Root movement uses calibrated image-space offsets and foot locking uses confidence and motion near the neutral floor estimate. Low-confidence joints briefly hold their last rotation and blend toward rest. Preview mirroring is independent, and Avatar Mode leaves capture running.

Avatar files can use an A-pose or T-pose with positive uniform armature scale. Import limits are 32 MiB, 250,000 vertices, and embedded PNG/JPEG images up to 2048 × 2048 and 16 megapixels total. Changing the avatar or its assignments keeps the capture session and clears the avatar reference. Restarting with another processing preset replaces the camera session and also requires calibration. A transient socket outage clears the pose and can reconnect to the same session. A lost camera requires a new capture after the device is available again. [Physical webcam acceptance checklist](../README.md#phase-6-final-acceptance)

## Editing/export
Open recording → scrub/play/loop → non-destructive trim and smoothing settings → save revision → select export format → validate → generate file → download. JSON retains timestamps and coordinate metadata; BVH resamples to fixed frame interval and includes hierarchy/rotation order. GLB/FBX require compatible rig and optional Blender. Verify exports by reimport.

## Failure states
Camera denied/busy/disconnected; no person; low confidence; stale WebSocket; backend offline; invalid rig; unsupported video; storage full; export failed. Each has clear status, retry or cancel, and no fabricated success. On shutdown release resources and mark incomplete recordings recoverable or failed.
