# MotionForge AI — Backend and Data Contract
Version 0.1 | Phase 4 tracking contract and planned downstream endpoints

## REST
Base `/api`. JSON responses and errors shaped as `{code,message,details?}`. Use UUID identifiers, UTC ISO timestamps for metadata, and monotonic relative milliseconds for motion. The tracking endpoints use 403 for forbidden access, 404 for unknown session, 409 for a state conflict, 422 for invalid input, 429 for a full preview pool and 503 for unavailable resources. Recording, upload, jobs, export and settings entries below describe future phases.
| Method/path | Contract |
|---|---|
| GET /health | status, version, legacy browser capabilities, engine availability, model files, worker state and transport readiness |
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
| GET /system/metrics | Compatibility FPS and capture-delivery-to-skeleton time, identified by `latency_scope` |
| GET/PATCH /settings | validated local preferences |

## Phase 4 tracking

| Method and path | Contract |
|---|---|
| GET /api/cameras | Configured camera IDs and labels. No camera probing |
| POST /api/tracking/start | Optional configuration object and `?session_id=UUID` for browser idempotency. Returns a session snapshot, HTTP 202 |
| POST /api/tracking/stop | Optional `{session_id}`. Returns a session snapshot, HTTP 202. Repeated stops are safe |
| GET /api/tracking/status | Lifecycle state, session ID, start time, active settings, requested and actual dimensions, active pose model, calibration, reset status, frames, tracking and metrics |
| PATCH /api/tracking/config | Merge supported runtime settings, including individual preview fields. Optional `?session_id=UUID` guards against session replacement. Restart-required fields return 409 with their names |
| POST /api/tracking/calibrate | Optional `{session_id}`. Evaluate a recent neutral-pose frame and return `calibrated`, UTC `timestamp`, visible joints and frame sequence. A stale or unsuitable frame returns 409 |
| POST /api/tracking/reset | Optional `{session_id}`. Return HTTP 202 and clear calibration, filters and model tracking. The camera and session continue |
| GET /api/tracking/metrics | Latest stage timing and session counters. The browser scopes reads with `?session_id=UUID` |

An identical start during `STARTING` or `RUNNING` returns the same session. Incompatible starts return 409 until the camera is released. Poll status after a 202. States are `IDLE`, `STARTING`, `RUNNING`, `STOPPING`, and `ERROR`. An unavailable model returns 503 at start. Camera or inference failures during startup or capture appear under `error` in the session snapshot. If the driver does not release in time, restart the API to recover access. Calibration data and metrics are held in memory for the session.

When a browser supplies a session UUID, retrying that UUID with the same configuration returns its snapshot. Supplying a different UUID while another session owns the camera returns 409, even if the requested configuration is identical. The UUID for this local contract is an identifier. Calibrated status can include estimated shoulder and hip width, torso length, and anatomical left/right arm and leg lengths in meters.

| Configuration | Supported values |
|---|---|
| Camera | `camera_index` in the configured allowlist, `camera_backend` = `auto`, `dshow`, or `msmf` |
| Capture | Optional `width` 160–1920, `height` 120–1080 and `target_fps` 1–60. The driver negotiates the actual capture properties |
| Models and scheduling | `preset` = `performance`, `balanced`, `quality`. Optional `pose_model` = `lite`, `full`, `heavy`. `hands` defaults false. Optional `hand_every` 1–30. `adaptive` defaults false with `adaptive_target_fps` 24 |
| Confidence | `detection_confidence`, `presence_confidence`, `tracking_confidence`, `landmark_confidence` each 0–1, default 0.5 |
| Runtime | `smoothing` = `off`, `responsive`, `balanced`, `stable`, default `balanced`. `bone_stabilization` and `auto_calibrate` default false |
| Runtime preview | `preview.max_width` 160–1280 and `max_height` 120–720, default 640×480. `jpeg_quality` 30–95, default 75. `fps` 1–30, default 12. `mirror`, `body_overlay`, `hand_overlay` default false |

The older capture routes adapt the same worker. Legacy RUNNING state is `active`. Both metrics endpoints use timing in milliseconds. Capture-to-skeleton timing begins after acquisition returns. Process CPU percent is reported relative to one logical core. Capture drops count skipped camera frames, separate from per-client transport coalescing. Transport rates are aggregate for the session, and the API omits or returns null for stages with no sample.

## WebSocket pose stream

When health advertises `compact_pose`, `&version=2&compact=true` omits the redundant v1 `landmarks` and `rotations` fields and retains the v2 geometry and metrics. Compact and raw are separate options. Normal v1 and v2 replies retain their existing fields.

Use `/ws/pose?session_id=UUID`. Version 1 is the default. Use `&version=2` for the extended payload or `&version=2&raw=true` for raw MediaPipe coordinates as well. The read-only server emits `status`, `error`, and `pose` messages. Status messages follow connection and idle heartbeats and report values such as `starting`, `tracked`, `low_confidence`, `no_person`, `stale`, or `stopped`. Errors carry a machine-readable code and message. Reconnect using the currently active session ID. Example abbreviated v1 pose:
```json
{"type":"pose","schema_version":1,"session_id":"uuid","seq":42,"t_ms":1400,"tracking":"tracked","source":"live","coordinate_system":"RH_Y_UP_HIP_RELATIVE","landmarks":[{"id":11,"image":[0.4,0.3,0.0],"world":[-0.2,0.5,0.1],"confidence":0.95,"valid":true}],"rotations":{},"metrics":{"inference_ms":25}}
```

`landmarks` is the sparse v1 body projection, keyed by anatomical ID. Each `world` point uses the active canonical view. v1 confidence uses the lower available visibility/presence when both exist and omits unscored entries. Parent-local quaternion rotations are reserved and currently represented by an empty object. Coordinates are estimated meters with +X image right, +Y up and +Z toward the camera, centered at the hip midpoint. Normalized image coordinates are independent of preview mirror. Missing and nonfinite coordinates become null.

V2 retains the v1 fields and adds the following.

- `frame_id` aliases `seq`. `body` holds up to 33 IDs, nullable `canonical` estimates and `stabilized` estimates when enabled. `world` is the active view and `valid` describes its coordinates. Visibility and presence come from the model where available.
- `hands.left` and `hands.right` each hold up to 21 independent IDs, `seq`, `t_ms`, body wrist ID, model handedness and classification score, wrist-relative offsets keyed by ID, scale estimate and method, nullable palm basis, bones and geometric angles. A skipped or missing hand is null. Unanchored world coordinates are null. The score applies to whole-hand classification.
- Body `bones`, `centers`, `angles_deg`, `calibration`, `smoothing` and expanded `metrics` describe the emitted view. Directions and angles are estimates derived from reconstructed geometry. `raw=true` also includes `raw.body` and `raw.hands` with each model's original image and world coordinates. Raw body and raw hand world origins differ.

## MJPEG preview

Clean preview samples directly from capture. With overlays enabled, a JPEG uses the matching inference frame and observations. One background encoder serves all viewers, and it drops work while busy. The same frame age limit applies to both transports. Queue depth and replacements are available in tracking metrics.

`GET /api/capture/{session_id}/preview` sends `multipart/x-mixed-replace; boundary=frame`. Each part carries `Content-Type: image/jpeg`, `Content-Length`, `X-Frame-Id`, and `X-Timestamp-Ms`. The worker uses one aspect-preserving preview configuration and encodes frames while viewers are connected. The optional image-space overlays come from the same capture sample as reconstruction.

WebSocket and MJPEG use the same session and frame identifiers. Each subscriber has one waiting packet and can skip different frames, so a matching ID indicates a common capture sample without implying simultaneous delivery. A browser image element does not expose multipart headers to JavaScript. Both transports share the eight-client local limit. Tracking routes require loopback peer and Host, and supplied browser origins must be allowed.

Phase 5 advertises local camera discovery and capture, model-backed body and hand tracking, canonical and stabilized skeletons, calibration, configuration and metrics. The frontend checks support for both transports and pose v2 before starting. One shared socket owns the current session subscription across workspaces. Bounded reconnects preserve session and frame ordering, and camera previews disconnect when their viewport closes. Live motion and camera images are transient.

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
