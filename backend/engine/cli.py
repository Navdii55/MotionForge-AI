import argparse
import json
import math
import sys
from contextlib import ExitStack, closing
from dataclasses import asdict
from pathlib import Path
from time import perf_counter

import cv2

from .calibration import calibrate
from .capture import open_capture, open_latest_camera
from .metrics import RunMetrics
from .overlay import Overlay, draw_overlay, fit_viewport
from .presets import DEFAULT_HAND_MODEL, PRESETS, pose_model_path
from .skeleton import reconstruct
from .stabilization import SMOOTHING_MODES, Stabilizer
from .tracking import require_model, track_frames
from .viewer import SkeletonViewer

WINDOW = "MotionForge AI | Tracking"
KEY_HINT = "L dots  H hands  B body  I IDs  C confidence  M mirror  F fullscreen  1/2/3 preset  R reset  Q/Esc quit"
VIEW_HINT = "3D: drag orbit, right drag pan, scroll or +/- zoom, click inspect, 4/5/6/7 view, 0 reset camera, V hands, N calibrate"
SMOOTHING_HINT = "S smoothing on/off  P next smoothing preset  G raw/filtered/overlay  K bone stabilization"
CAMERA_BACKENDS = {"auto": cv2.CAP_ANY, "dshow": cv2.CAP_DSHOW, "msmf": cv2.CAP_MSMF}


def _unit_interval(value: str) -> float:
    number = float(value)
    if not 0 <= number <= 1:
        raise argparse.ArgumentTypeError("expected a confidence between 0 and 1")
    return number


def _parse_args():
    parser = argparse.ArgumentParser(description="Run local MediaPipe body and optional hand tracking.")
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--camera", type=int, default=0, help="OpenCV camera index (default: 0)")
    source.add_argument("--video", type=Path, help="Local video file")
    parser.add_argument("--camera-backend", choices=CAMERA_BACKENDS, help="Override the OpenCV webcam driver backend")
    parser.add_argument("--preset", choices=PRESETS, default="performance", help="Initial capture and inference settings")
    parser.add_argument("--width", type=int, help="Override the initial webcam width")
    parser.add_argument("--height", type=int, help="Override the initial webcam height")
    model = parser.add_mutually_exclusive_group()
    model.add_argument("--pose-model", choices=("lite", "full", "heavy"))
    model.add_argument("--model", type=Path, help="Path override for the pose task")
    parser.add_argument("--hand-model", type=Path, default=DEFAULT_HAND_MODEL)
    parser.add_argument("--hands", action=argparse.BooleanOptionalAction, default=False)
    parser.add_argument("--hand-every", type=int, help="Run hands every N processed body frames")
    parser.add_argument("--body-size", type=int, help="Maximum body inference input edge in pixels")
    parser.add_argument("--hand-size", type=int, help="Maximum hand inference input edge in pixels")
    parser.add_argument("--adaptive", action="store_true", help="Adapt hand frequency without switching preset or model")
    parser.add_argument("--target-fps", type=float, default=24)
    parser.add_argument("--detection-confidence", type=_unit_interval, default=0.5)
    parser.add_argument("--presence-confidence", type=_unit_interval, default=0.5)
    parser.add_argument("--tracking-confidence", type=_unit_interval, default=0.5)
    parser.add_argument("--landmark-confidence", type=_unit_interval, default=0.5, help="Body overlay and wrist confidence threshold")
    parser.add_argument("--landmark-size", type=int, default=2)
    parser.add_argument("--hide-landmarks", action="store_true")
    parser.add_argument("--mirror", action="store_true", help="Mirror the preview while preserving anatomical labels")
    parser.add_argument("--fullscreen", action="store_true")
    parser.add_argument("--headless", action="store_true", help="Run without an OpenCV window")
    parser.add_argument("--reconstruct", action="store_true", help="Build canonical skeletons and report their latency")
    parser.add_argument("--view-3d", action="store_true", help="Render synchronized 3D and camera panels, offscreen with --headless")
    parser.add_argument("--calibrate", action="store_true", help="Measure the first reliable neutral standing pose")
    smoothing = parser.add_mutually_exclusive_group()
    smoothing.add_argument("--smoothing", type=str.lower, choices=SMOOTHING_MODES, help="3D smoothing preset (default: balanced)")
    smoothing.add_argument("--no-smoothing", dest="smoothing", action="store_const", const="off")
    parser.add_argument("--bones", action=argparse.BooleanOptionalAction, default=False, help="Enable conservative length stabilization")
    parser.add_argument("--skeleton-view", choices=("filtered", "raw", "overlay"), default="filtered")
    for group in ("body", "finger"):
        for parameter in ("min-cutoff", "beta", "derivative-cutoff"):
            parser.add_argument(f"--{group}-{parameter}", type=float, help=f"Override the {group} {parameter} for enabled presets")
    parser.add_argument("--frames", type=int, help="Stop after this many measured results")
    parser.add_argument("--warmup-frames", type=int, default=0, help="Exclude these initial results from benchmark metrics")
    args = parser.parse_args()
    for field in ("width", "height", "hand_every", "body_size", "hand_size", "landmark_size", "frames", "target_fps"):
        value = getattr(args, field)
        if value is not None and (not math.isfinite(value) or value <= 0):
            parser.error(f"--{field.replace('_', '-')} must be positive")
    if args.camera < 0 or args.warmup_frames < 0:
        parser.error("camera index and warm-up frame count must be nonnegative")
    if args.headless and (args.fullscreen or args.mirror):
        parser.error("--fullscreen and --mirror apply to the diagnostic window")
    if args.video is not None and args.camera_backend is not None:
        parser.error("--camera-backend requires a webcam source")
    overrides = []
    for group in ("body", "finger"):
        values = {}
        for parameter in ("min_cutoff", "beta", "derivative_cutoff"):
            value = getattr(args, f"{group}_{parameter}")
            if value is None:
                continue
            if not math.isfinite(value) or value < 0 or (parameter != "beta" and value == 0):
                parser.error(f"invalid --{group}-{parameter.replace('_', '-')}")
            values[parameter] = value
        overrides.append(values)
    args.reconstruct = args.reconstruct or args.bones or args.smoothing is not None or any(overrides)
    args.stabilizer = Stabilizer(args.smoothing or "balanced", bones=args.bones,
                                 body_overrides=overrides[0], finger_overrides=overrides[1])
    return args


def _pose_model(args, preset_name):
    variant = args.pose_model or PRESETS[preset_name].pose_model
    path = args.model or pose_model_path(variant)
    if args.model is None and args.pose_model is None and variant == "full" and not path.is_file():
        print("Quality preset: Pose Full is missing. Using Pose Lite at Quality settings.", file=sys.stderr, flush=True)
        path = pose_model_path("lite")
    require_model(path)
    return path


def _fullscreen(style: Overlay, enabled: bool) -> None:
    try:
        cv2.setWindowProperty(WINDOW, cv2.WND_PROP_FULLSCREEN, cv2.WINDOW_FULLSCREEN if enabled else cv2.WINDOW_NORMAL)
        if cv2.getWindowProperty(WINDOW, cv2.WND_PROP_FULLSCREEN) != int(enabled):
            raise RuntimeError("Window backend rejected fullscreen mode")
    except (cv2.error, RuntimeError) as exc:
        print(f"Fullscreen unavailable: {exc}", file=sys.stderr, flush=True)
    else:
        style.fullscreen = enabled


def _calibration_result(skeleton):
    try:
        result = calibrate(skeleton)
    except ValueError as exc:
        return None, str(exc)
    print("Estimated neutral calibration " + json.dumps(asdict(result)), flush=True)
    return result, "Neutral calibration captured"


def _run_session(args, frames, model, name, style, hands, budget):
    preset = PRESETS[name]
    stats = RunMetrics()
    resolution = None
    warmup = args.warmup_frames
    hand_every = args.hand_every or preset.hand_every
    viewer = args.viewer
    stabilizer = getattr(args, "stabilizer", None)
    previous_smoothing = "balanced"
    if stabilizer is not None:
        stabilizer.reset()
        if stabilizer.preset != "off":
            previous_smoothing = stabilizer.preset
    reconstruct_enabled = bool(viewer or args.reconstruct or args.calibrate)
    reference = stabilizer.calibration if stabilizer is not None else None
    calibration_pending = args.calibrate and reference is None
    calibration_notice = "Neutral calibration captured" if reference is not None else ""
    last_seq = last_ms = -1
    try:
        with closing(track_frames(
            frames, live=args.video is None, model=model, hand_model=args.hand_model if hands else None,
            hand_every=hand_every, body_size=args.body_size or preset.body_size, hand_size=args.hand_size or preset.hand_size,
            adaptive_target=args.target_fps if args.adaptive and args.video is None else None,
            detection_confidence=args.detection_confidence, presence_confidence=args.presence_confidence,
            tracking_confidence=args.tracking_confidence, landmark_confidence=args.landmark_confidence,
        )) as poses:
            for index, (frame, pose) in enumerate(poses):
                if (pose.seq, pose.t_ms) != (frame.seq, frame.t_ms) or pose.seq <= last_seq or pose.t_ms <= last_ms:
                    raise RuntimeError("Rejected an out-of-order or mismatched camera and pose frame.")
                last_seq, last_ms = pose.seq, pose.t_ms
                height, width = frame.bgr.shape[:2]
                window_width, window_height = (min(2 * width, 1440), min(height, 900)) if viewer else (width, height)
                if resolution != (width, height):
                    resolution = width, height
                    print(f"{pose.source}: {width}x{height} | {name} | {model.stem} | hands {'on' if hands else 'off'}", flush=True)
                    if not args.headless and style.frame_size != resolution:
                        if not style.fullscreen:
                            cv2.resizeWindow(WINDOW, window_width, window_height)
                        style.frame_size = resolution
                skeleton = reconstruct(pose, args.landmark_confidence) if reconstruct_enabled else None
                if calibration_pending and skeleton is not None:
                    reference, calibration_notice = _calibration_result(skeleton)
                    calibration_pending = reference is None
                    if reference is not None and stabilizer is not None:
                        stabilizer.calibration = reference
                motion = stabilizer.apply(skeleton) if stabilizer is not None and skeleton is not None else None

                render_ms = overlay_ms = raster_ms = display_ms = None
                if not args.headless or viewer is not None:
                    render_started = perf_counter()
                    hand_count = int(pose.left_hand is not None) + int(pose.right_hand is not None)
                    hand_ms = f"{pose.metrics.hand_ms:.1f} ms" if pose.metrics.hand_ms is not None else "skipped" if hands else "off"
                    if args.adaptive and pose.metrics.hand_every is not None:
                        hand_ms += f" [1/{pose.metrics.hand_every}]"
                    capture_fps = f"{stats.capture_fps:.1f}" if args.video is None else "file"
                    rows = [
                        f"{width}x{height}  {name}  {model.stem.replace('pose_landmarker_', '')}",
                        f"Capture {capture_fps}  Processed {stats.processed_fps:.1f} FPS  Dropped {stats.dropped}",
                        f"Body {pose.metrics.inference_ms:.1f} ms  Hands {hand_count}/2  {hand_ms}  {pose.tracking.replace('_', ' ')}",
                    ]
                    if viewer is None and calibration_notice:
                        rows.append(calibration_notice)
                    image = draw_overlay(frame.bgr, pose, style, args.landmark_confidence, rows)
                    overlay_ms = (perf_counter() - render_started) * 1000
                    if not args.headless:
                        _, _, reported_w, reported_h = cv2.getWindowImageRect(WINDOW)
                        if min(reported_w, reported_h) > 0:
                            window_width, window_height = reported_w, reported_h
                    if viewer is not None and skeleton is not None:
                        raster_started = perf_counter()
                        image = viewer.render(image, skeleton, style, window_width, window_height, calibration_notice, motion=motion)
                        raster_ms = (perf_counter() - raster_started) * 1000
                    else:
                        image = fit_viewport(image, window_width, window_height)
                    render_ms = (perf_counter() - render_started) * 1000
                if not args.headless:
                    display_started = perf_counter()
                    cv2.imshow(WINDOW, image)
                    key = cv2.waitKey(1) & 0xFF
                    display_ms = (perf_counter() - display_started) * 1000
                if index >= warmup:
                    stats.add(frame, pose, skeleton, render_ms, motion=motion, overlay_ms=overlay_ms,
                              raster_ms=raster_ms, display_ms=display_ms)
                    if budget is not None and stats.count >= budget:
                        return "q", stats.count

                if args.headless:
                    continue
                if key == 27 or cv2.getWindowProperty(WINDOW, cv2.WND_PROP_VISIBLE) < 1:
                    return "q", stats.count
                char = chr(key).lower()
                toggles = {"l": "dots", "b": "body", "i": "ids", "c": "confidence", "m": "mirrored"}
                if char in toggles:
                    attr = toggles[char]
                    setattr(style, attr, not getattr(style, attr))
                elif char == "f":
                    _fullscreen(style, not style.fullscreen)
                elif char == "n" and skeleton is not None:
                    reference, calibration_notice = _calibration_result(skeleton)
                    if reference is not None and stabilizer is not None:
                        stabilizer.calibration = reference
                elif char in "spk" and stabilizer is not None and reconstruct_enabled:
                    if char == "s":
                        if stabilizer.preset == "off":
                            stabilizer.set_preset(previous_smoothing)
                        else:
                            previous_smoothing = stabilizer.preset
                            stabilizer.set_preset("off")
                    elif char == "p":
                        stabilizer.set_preset(SMOOTHING_MODES[(SMOOTHING_MODES.index(stabilizer.preset) + 1) % len(SMOOTHING_MODES)])
                        if stabilizer.preset != "off":
                            previous_smoothing = stabilizer.preset
                    else:
                        stabilizer.bones = not stabilizer.bones
                    print(f"Smoothing {stabilizer.preset} | bones {'on' if stabilizer.bones else 'off'}", flush=True)
                elif char == "g" and viewer is not None:
                    modes = ("filtered", "raw", "overlay")
                    viewer.visualization = modes[(modes.index(viewer.visualization) + 1) % len(modes)]
                elif viewer is not None and char in "04567v+-=":
                    if char == "0":
                        viewer.reset()
                    elif char == "v":
                        viewer.hands = not viewer.hands
                    elif char in "+-=":
                        viewer.zoom(1.15 if char == "-" else 1 / 1.15)
                    else:
                        viewer.view(char)
                elif char == "h" and not hands and not args.hand_model.is_file():
                    print(f"Hand tracking unavailable. Download {args.hand_model.name} as described in the README.",
                          file=sys.stderr, flush=True)
                elif char in "qhr123":
                    return char, stats.count
    finally:
        if calibration_pending and calibration_notice:
            print(f"Neutral calibration unavailable: {calibration_notice}", file=sys.stderr, flush=True)
        if stats.count:
            width, height = resolution
            report = {"resolution": f"{width}x{height}", "preset": name, "model": model.stem,
                      "hands": hands, "hand_every": hand_every if hands else None, **stats.summary()}
            if reconstruct_enabled and stabilizer is not None:
                report.update(smoothing=stabilizer.preset, bone_stabilization=stabilizer.bones,
                              skeleton_view=viewer.visualization if viewer is not None else None)
            print("Summary " + json.dumps(report), flush=True)
    return "q", stats.count


def main() -> int:
    args = _parse_args()
    args.viewer = SkeletonViewer() if args.view_3d else None
    if args.viewer is not None:
        args.viewer.visualization = args.skeleton_view
    name, hands = args.preset, args.hands
    style = Overlay(dots=not args.hide_landmarks, mirrored=args.mirror, dot_size=args.landmark_size)
    use_requested_size = True
    budget = args.frames
    window_ready = False
    try:
        if hands:
            require_model(args.hand_model)
        if args.adaptive and args.video is not None:
            print("Adaptive throughput uses the live camera clock. Video uses the configured hand interval.", file=sys.stderr)
        with ExitStack() as session, ExitStack() as camera:
            video_frames = session.enter_context(open_capture(args.video, 0, 0)) if args.video is not None else None
            frames = video_frames
            camera_size = None
            if not args.headless:
                cv2.namedWindow(WINDOW, cv2.WINDOW_NORMAL | cv2.WINDOW_FREERATIO)
                window_ready = True
                print(KEY_HINT, flush=True)
                if args.viewer is not None:
                    cv2.setMouseCallback(WINDOW, args.viewer.mouse)
                    print(VIEW_HINT, flush=True)
                    print(SMOOTHING_HINT, flush=True)
                if args.fullscreen:
                    _fullscreen(style, True)
            while True:
                model = _pose_model(args, name)
                preset = PRESETS[name]
                width = (args.width if use_requested_size else None) or preset.width
                height = (args.height if use_requested_size else None) or preset.height
                if video_frames is None and camera_size != (width, height):
                    camera.close()
                    camera_options = {"backend": CAMERA_BACKENDS[args.camera_backend]} if args.camera_backend else {}
                    frames = camera.enter_context(open_latest_camera(args.camera, width, height, **camera_options))
                    camera_size = width, height
                action, count = _run_session(args, frames, model, name, style, hands, budget)
                if budget is not None:
                    budget -= count
                if action == "q" or budget == 0:
                    break
                if action == "h":
                    hands = not hands
                elif action in "123":
                    name = tuple(PRESETS)[int(action) - 1]
                    use_requested_size = False
    except KeyboardInterrupt:
        pass
    except (OSError, RuntimeError, ValueError, cv2.error) as exc:
        print(f"Tracking failed: {exc}", file=sys.stderr)
        return 1
    finally:
        if window_ready:
            cv2.destroyAllWindows()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
