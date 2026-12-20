# MotionForge AI — Backend and Data Contract
Version 0.1 | Proposed API; implement incrementally

## REST
Base /api; JSON responses; errors {code,message,details?}. UUID identifiers. UTC ISO timestamps for metadata; monotonic relative milliseconds for motion. 400 invalid input, 404 missing, 409 busy, 413 too large, 503 unavailable.
| Method/path | Contract |
|---|---|
| GET /health | status, version, capabilities |
| GET /devices | camera IDs and labels |
| POST /capture/start | camera_id, width, height, target_fps → session_id, status |
| POST /capture/stop | session_id → status |
| GET /capture/status | active session, state, measured metrics |
| GET /capture/{id}/preview | MJPEG stream, active session only |
| POST /capture/{id}/calibrate | neutral pose calibration result |
| POST /capture/{id}/record/start | recording_id |
| POST /capture/{id}/record/stop | recording metadata |
| POST /video/process | multipart file → job_id |
| GET /jobs/{id} | state, progress, error, result_id |
| POST /jobs/{id}/cancel | cancellation status |
| GET /recordings | paginated metadata |
| GET /recordings/{id} | metadata |
| GET /recordings/{id}/motion | timestamped motion file |
| PATCH /recordings/{id} | rename |
| DELETE /recordings/{id} | remove metadata and owned files |
| POST /recordings/{id}/revisions | trim start/end, smoothing options |
| POST /exports | recording_id, revision_id?, format, options → job_id |
| GET /exports/{id}/download | validated local file |
| GET /system/metrics | measured FPS, latency, dropped frames |
| GET/PATCH /settings | validated local preferences |

## WebSocket /ws/pose?session_id=UUID
Server messages: pose, status, error. Example pose:
```json
{"type":"pose","schema_version":1,"session_id":"uuid","seq":42,"t_ms":1400,"tracking":"tracked","source":"live","coordinate_system":"RH_Y_UP_HIP_RELATIVE","landmarks":[{"id":11,"image":[0.4,0.3,0.0],"world":[-0.2,0.5,0.1],"confidence":0.95,"valid":true}],"rotations":{"left_upper_arm":[0,0,0,1]},"metrics":{"inference_ms":25}}
```
Example is abbreviated; body packets contain 33 entries when available. Missing coordinates null, not zero. Confidence is model-derived visibility/presence, not calibrated accuracy. Quaternion xyzw, parent-local; world estimates in meters, image normalized. Status values starting/tracked/low_confidence/no_person/stale/stopped/error. Client discards stale/out-of-order frames. No unbounded queues. Preview fixtures use source=preview and never originate from Live endpoint.

Phase 1.1's local Python frame keeps the body landmarks and each anatomical hand in separate fields. Body world coordinates are hip-centered and each hand has its own hand-centered world coordinates. An associated hand carries model handedness and its classification score, with no derived finger confidence. The standalone diagnostic does not change the REST capabilities or the future canonical WebSocket schema.

## SQLite tables
- capture_sessions(id PK, source, state, started_at, ended_at, config_json)
- recordings(id PK, session_id FK, name, duration_ms, frame_count, motion_path, state, created_at)
- revisions(id PK, recording_id FK, trim_start_ms, trim_end_ms, options_json, created_at)
- avatars(id PK, name, asset_path, rig_type, license)
- bone_mappings(id PK, avatar_id FK, mapping_json, rest_pose_json)
- calibrations(id PK, session_id FK, data_json, created_at)
- exports(id PK, recording_id FK, revision_id nullable FK, format, path, state, created_at)
- jobs(id PK, kind, state, progress, error_code, result_id)
- app_settings(key PK, value_json)

Enable foreign keys; use migrations; store motion in versioned JSONL or compressed files, not one row per joint. Use atomic rename and reconcile interrupted writes at startup. File paths relative to controlled data root; validate containment. Deletion handles dependent revisions/exports and active jobs safely. No raw video by default. Suggested initial upload limit 250 MB/5 minutes, configurable and tested. No auth for loopback-only prototype; public access prohibited until secured.
