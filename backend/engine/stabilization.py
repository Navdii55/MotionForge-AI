from collections import deque
from dataclasses import dataclass, replace
from math import hypot, isfinite, pi
from statistics import median
from time import perf_counter

import numpy as np
from numpy.typing import NDArray

from .calibration import NeutralCalibration
from .geometry import add, finite, scaled, sub
from .pose import XYZ
from .skeleton import BODY_EDGES, HAND_EDGES, LIMB_EDGES, HandSkeleton, Joint, SkeletonFrame, body_geometry, hand_geometry

MAX_GAP_MS = 350
BONE_CONFIDENCE = .72


@dataclass(frozen=True, slots=True)
class FilterSettings:
    min_cutoff: float
    beta: float
    derivative_cutoff: float

    def __post_init__(self):
        if not all(isfinite(v) for v in (self.min_cutoff, self.beta, self.derivative_cutoff)) or (
            min(self.min_cutoff, self.derivative_cutoff) <= 0 or self.beta < 0
        ):
            raise ValueError("Filter cutoffs must be finite and positive, and beta must be finite and nonnegative.")


SMOOTHING = {
    "responsive": (FilterSettings(5., 8., 2.), FilterSettings(7., 12., 2.)),
    "balanced": (FilterSettings(2., 6., 1.5), FilterSettings(3., 14., 2.)),
    "stable": (FilterSettings(.8, 3., 1.), FilterSettings(1.4, 8., 1.4)),
}
SMOOTHING_MODES = ("off", *SMOOTHING)


class OneEuro:
    def __init__(self, count: int, settings: FilterSettings):
        self.settings = settings
        self.raw = np.zeros((count, 3))
        self.filtered = np.zeros_like(self.raw)
        self.velocity = np.zeros_like(self.raw)
        self.valid = np.zeros(count, dtype=bool)
        self.last_ms = None

    def reset(self) -> None:
        self.valid.fill(False)
        self.last_ms = None

    def update(self, samples: NDArray[np.float64], t_ms: float) -> NDArray[np.float64]:
        samples = np.asarray(samples, dtype=np.float64)
        if samples.shape != self.raw.shape:
            raise ValueError("One Euro samples must match the joint count and have three axes.")
        current = np.isfinite(samples).all(axis=1)
        result = np.where(current[:, None], samples, np.nan)
        if not isfinite(t_ms) or t_ms < 0:
            self.reset()
            return result
        elapsed = t_ms - self.last_ms if self.last_ms is not None else 0
        if not 0 < elapsed <= MAX_GAP_MS:
            self.reset()
        continuing = current & self.valid
        derivative = np.zeros_like(samples)
        dt = elapsed / 1000
        if continuing.any():
            settings = self.settings
            with np.errstate(over="ignore", invalid="ignore", divide="ignore"):
                alpha_d = dt / (dt + 1 / (2 * pi * settings.derivative_cutoff))
                raw_v = (samples[continuing] - self.raw[continuing]) / dt
                speed = alpha_d * raw_v + (1 - alpha_d) * self.velocity[continuing]
                cutoff = settings.min_cutoff + settings.beta * np.abs(speed)
                alpha = dt / (dt + 1 / (2 * pi * cutoff))
                filtered = alpha * samples[continuing] + (1 - alpha) * self.filtered[continuing]
            usable = np.isfinite(speed).all(axis=1) & np.isfinite(filtered).all(axis=1)
            indices = np.flatnonzero(continuing)[usable]
            derivative[indices] = speed[usable]
            result[indices] = filtered[usable]

        self.raw[current] = samples[current]
        self.filtered[current] = result[current]
        self.velocity[:] = derivative
        self.valid[:] = current
        self.last_ms = t_ms
        return result


@dataclass(frozen=True, slots=True)
class StabilizedFrame:
    raw: SkeletonFrame
    filtered: SkeletonFrame
    preset: str
    bone_enabled: bool
    filter_ms: float = 0.
    bone_ms: float = 0.
    corrected_bones: int = 0
    bone_reference: str = "none"


def _filter_joints(bank: OneEuro, positions: dict[int, XYZ | None], t_ms: int) -> dict[int, XYZ]:
    samples = np.full_like(bank.raw, np.nan)
    for id_, point in positions.items():
        if point is not None and 0 <= id_ < len(samples):
            samples[id_] = point
    values = bank.update(samples, t_ms).tolist()
    return {id_: tuple(values[id_]) for id_ in positions if 0 <= id_ < len(values) and isfinite(values[id_][0])}


def _constrain(points, edges, reference, eligible):
    corrected = 0
    adjusted = points.copy()
    for parent, child in edges:
        a, b = points.get(parent), points.get(child)
        if a is None or b is None:
            continue
        vector = sub(b, a)
        length = hypot(*vector)
        target = reference.get((parent, child)) if parent in eligible and child in eligible else None
        delta = 0.
        if target is not None and isfinite(target) and target > 1e-8 and isfinite(length) and length > 1e-8:
            delta = max(-.08 * length, min(.08 * length, .6 * (target - length)))
        if delta or adjusted[parent] != a:
            moved = finite(add(adjusted[parent], scaled(vector, 1 + delta / length) if delta else vector))
            if moved is not None:
                adjusted[child] = moved
                corrected += bool(delta)
    return adjusted, corrected


class Stabilizer:
    def __init__(self, preset="balanced", *, bones=False, body_overrides=None, finger_overrides=None, hand_recovery_ms=0):
        self.bones = bones
        self.calibration: NeutralCalibration | None = None
        self._body_overrides = body_overrides or {}
        self._finger_overrides = finger_overrides or {}
        self.hand_recovery_ms = hand_recovery_ms
        self.set_preset(preset)

    def set_preset(self, preset: str) -> None:
        if preset not in SMOOTHING_MODES:
            raise ValueError(f"Unknown smoothing preset: {preset}")
        self.preset = preset
        body, fingers = SMOOTHING.get(preset, SMOOTHING["balanced"])
        self.body = OneEuro(33, replace(body, **self._body_overrides))
        self.hands = {side: OneEuro(21, replace(fingers, **self._finger_overrides)) for side in ("left", "right")}
        self.reset()

    def reset(self) -> None:
        self.body.reset()
        for bank in self.hands.values():
            bank.reset()
        self._last_frame = None
        self._samples = {edge: deque(maxlen=12) for edge in LIMB_EDGES}
        self._estimated = {}

    def _body_references(self, raw: SkeletonFrame, eligible):
        if self.calibration is not None:
            return {(a, b): length for a, b, length in self.calibration.limb_segments_m}, "calibrated"
        seen = {(bone.parent, bone.child): bone.length_m for bone in raw.bones if raw.tracking == "tracked"}
        for edge, samples in self._samples.items():
            length = seen.get(edge)
            if edge in self._estimated:
                continue
            if length is None or not .08 <= length <= .8 or any(id_ not in eligible for id_ in edge):
                samples.clear()
                continue
            samples.append(length)
            if len(samples) == samples.maxlen and max(samples) - min(samples) <= .12 * median(samples):
                self._estimated[edge] = median(samples)
        return self._estimated, "estimated" if self._estimated else "learning"

    def _hand(self, raw, hand, side, body):
        bank = self.hands[side]
        wrist = body.get(15 if side == "left" else 16)
        if hand is None:
            recoverable = bank.last_ms is not None and 0 < raw.t_ms - bank.last_ms <= self.hand_recovery_ms
            if wrist is None or (raw.inference.hand_ms is not None and not recoverable):
                bank.reset()
            return None, 0., 0
        if (hand.seq, hand.t_ms, hand.side, hand.wrist_id) != (raw.seq, raw.t_ms, side, 15 if side == "left" else 16):
            bank.reset()
            return None, 0., 0
        if wrist is None or not hand.aligned or not .7 <= hand.scale <= 1.4:
            bank.reset()
            if hand.aligned:
                hand = replace(hand, joints=tuple(replace(joint, position=None) for joint in hand.joints), bones=())
            return hand, 0., 0

        local = _filter_joints(bank, {joint.id: scaled(offset, hand.scale) if joint.valid and (offset := finite(joint.wrist_relative)) is not None
                                     else None for joint in hand.joints}, raw.t_ms)
        if 0 not in local:
            bank.reset()
            return None, 0., 0
        local[0] = (0., 0., 0.)
        elapsed, count = 0., 0
        measured = getattr(self.calibration, f"{side}_hand") if self.calibration is not None else None
        if self.bones and measured is not None and (hand.handedness_score or 0.) >= .65:
            start = perf_counter()
            local, count = _constrain(local, HAND_EDGES, {(a, b): length for a, b, length in measured.segments_m}, local)
            elapsed = (perf_counter() - start) * 1000
        world = {id_: finite(add(wrist, point)) for id_, point in local.items()}
        offsets = {id_: scaled(point, 1 / hand.scale) for id_, point in local.items()}
        bones, angles, palm = hand_geometry(offsets, world)
        joints = tuple(replace(joint, position=world.get(joint.id), wrist_relative=offsets.get(joint.id)) for joint in hand.joints)
        return replace(hand, joints=joints, bones=bones, angles=angles, palm=palm), elapsed, count

    def apply(self, raw: SkeletonFrame) -> StabilizedFrame:
        if self.preset == "off":
            return StabilizedFrame(raw, raw, self.preset, self.bones)
        start = perf_counter()
        if not isinstance(raw.t_ms, (int, float)) or not isfinite(raw.t_ms) or raw.t_ms < 0 or type(raw.seq) is not int or raw.seq < 0 or (self._last_frame is not None and (
            raw.source != self._last_frame[0] or raw.seq <= self._last_frame[1] or raw.t_ms <= self._last_frame[2]
        )):
            self.reset()
            return StabilizedFrame(raw, raw, self.preset, self.bones)
        if raw.tracking == "no_person" or (self._last_frame is not None and raw.t_ms - self._last_frame[2] > MAX_GAP_MS):
            self.reset()
        self._last_frame = (raw.source, raw.seq, raw.t_ms)
        if raw.tracking == "no_person":
            return StabilizedFrame(raw, raw, self.preset, self.bones, (perf_counter() - start) * 1000)

        body = _filter_joints(self.body, {joint.id: finite(joint.position) for joint in raw.body}, raw.t_ms)
        bone_ms, corrections, reference_mode = 0., 0, "none"
        if self.bones:
            bone_start = perf_counter()
            eligible = {joint.id for joint in raw.body if (joint.confidence or 0.) >= BONE_CONFIDENCE}
            references, reference_mode = self._body_references(raw, eligible)
            body, corrections = _constrain(body, BODY_EDGES, references, eligible)
            bone_ms = (perf_counter() - bone_start) * 1000
        left, left_ms, left_n = self._hand(raw, raw.left_hand, "left", body)
        right, right_ms, right_n = self._hand(raw, raw.right_hand, "right", body)
        hips, shoulders, bones, angles, orientations = body_geometry(body)
        joints = tuple(replace(joint, position=body.get(joint.id)) for joint in raw.body)
        filtered = replace(raw, body=joints, left_hand=left, right_hand=right, hip_center=hips, shoulder_center=shoulders,
                           bones=bones, angles=angles, orientations=orientations)
        bone_ms += left_ms + right_ms
        return StabilizedFrame(raw, filtered, self.preset, self.bones, max(0., (perf_counter() - start) * 1000 - bone_ms),
                               bone_ms, corrections + left_n + right_n, reference_mode)
