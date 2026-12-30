from dataclasses import replace
from math import cos, dist, pi, sin

import numpy as np
import pytest

from backend.engine.calibration import calibrate
from backend.engine.geometry import add, sub
from backend.engine.skeleton import reconstruct
from backend.engine.stabilization import FilterSettings, OneEuro, SMOOTHING, Stabilizer
from backend.tests.test_skeleton import NEUTRAL, body, hand, pose


def test_one_euro_uses_filtered_derivative_and_independent_axis_cutoffs():
    settings = FilterSettings(2., 3., 1.)
    bank = OneEuro(1, settings)
    bank.update(np.zeros((1, 3)), 0)
    step = np.array([[.2, -.01, 0.]])
    actual = bank.update(step, 100)
    dt = .1
    derivative = (step / dt) * (dt / (dt + 1 / (2 * pi)))
    cutoff = 2 + 3 * np.abs(derivative)
    assert actual == pytest.approx(step * (dt / (dt + 1 / (2 * pi * cutoff))))
    next_step = step * 2
    actual_next = bank.update(next_step, 150)
    dt = .05
    a_d = dt / (dt + 1 / (2 * pi))
    cutoff = 2 + 3 * np.abs(a_d * step / dt + (1 - a_d) * derivative)
    alpha = dt / (dt + 1 / (2 * pi * cutoff))
    assert actual_next == pytest.approx(alpha * next_step + (1 - alpha) * actual)


def test_constant_and_stationary_jitter_and_fast_response():
    bank = OneEuro(1, SMOOTHING["balanced"][0])
    point = np.array([[.2, -.4, 2.]])
    for ms in range(0, 1800, 33):
        assert bank.update(point, ms) == pytest.approx(point)

    rng = np.random.default_rng(27)
    noise = rng.normal(0, .006, (180, 1, 3))
    filtered = np.array([bank.update(point + offsets, 2000 + i * 33) - point for i, offsets in enumerate(noise)])
    assert np.std(filtered[15:]) < .65 * np.std(noise[15:])

    adaptive = OneEuro(1, SMOOTHING["balanced"][0])
    fixed = OneEuro(1, FilterSettings(2., 0., 1.5))
    for i, x in enumerate((0, 0, 0, .22, .44, .66, .88)):
        sample = np.array([[x, 0, 0]])
        adaptive_end = adaptive.update(sample, i * 33)
        fixed_end = fixed.update(sample, i * 33)
    assert adaptive_end[0, 0] > .90 * x
    assert adaptive_end[0, 0] > fixed_end[0, 0]


def test_invalid_timestamps_gaps_missing_points_and_extreme_values_reset():
    bank = OneEuro(2, FilterSettings(1, 0, 1))
    zero, one, two = np.zeros((2, 3)), np.ones((2, 3)), np.full((2, 3), 2.)
    bank.update(zero, 0)
    assert bank.update(one, 20)[0, 0] < 1
    assert bank.update(two, 20) == pytest.approx(two)
    assert bank.update(one, float("nan")) == pytest.approx(one)
    assert bank.update(zero, 40) == pytest.approx(zero)
    missing = one.copy()
    missing[0, 1] = np.inf
    assert np.isnan(bank.update(missing, 75)[0]).all()
    partial = bank.update(two, 90)
    assert partial[0] == pytest.approx(two[0]) and partial[1, 0] < 2
    assert bank.update(zero, 600) == pytest.approx(zero)
    bank.update(np.full((2, 3), -1e308), 700)
    assert np.isfinite(bank.update(np.full((2, 3), 1e308), 712)).all()
    with pytest.raises(ValueError):
        FilterSettings(0, 2, 1)
    with pytest.raises(ValueError):
        bank.update(np.zeros((3, 3)), 1000)


def _at(frame, seq, ms, *, hand_observed=True):
    return replace(frame, seq=seq, t_ms=ms,
                   inference=replace(frame.inference, hand_ms=3. if hand_observed else None),
                   left_hand=replace(frame.left_hand, seq=seq, t_ms=ms) if frame.left_hand is not None else None,
                   right_hand=replace(frame.right_hand, seq=seq, t_ms=ms) if frame.right_hand is not None else None)


def _joints(frame):
    return {point.id: point.position for point in frame.body}


def _finger(hand_frame, id_=8):
    return next(point for point in hand_frame.joints if point.id == id_)


def test_stabilized_hands_are_independent_and_anchored_to_filtered_wrists():
    initial = reconstruct(pose(left=hand("left"), right=hand("right")))
    moved = reconstruct(pose(body({**NEUTRAL, 15: (.33, 0., .1), 16: (-.29, .04, 0.)}), left=hand("left"), right=hand("right")))
    left = moved.left_hand
    tip = _finger(left)
    shifted = replace(tip, wrist_relative=add(tip.wrist_relative, (0., 0., .06)))
    moved = replace(moved, left_hand=replace(left, joints=tuple(shifted if p.id == tip.id else p for p in left.joints)))
    stabilizer = Stabilizer()
    stabilizer.apply(_at(initial, 1, 0))
    current = _at(moved, 2, 33)
    result = stabilizer.apply(current)
    output = result.filtered
    assert result.raw is current
    assert _joints(output)[15] != _joints(current)[15]
    for h in (output.left_hand, output.right_hand):
        assert _finger(h, 0).position == _joints(output)[h.wrist_id]
    assert _finger(output.left_hand).wrist_relative[2] < shifted.wrist_relative[2]
    assert _finger(output.right_hand).wrist_relative == pytest.approx(_finger(initial.right_hand).wrist_relative)
    assert _finger(output.left_hand).raw_world == tip.raw_world
    assert current.left_hand.joints[8].wrist_relative == shifted.wrist_relative


def test_hand_skip_never_displays_stale_hand_and_observed_loss_restarts_it():
    start = reconstruct(pose(left=hand("left"), right=hand("right")))
    stabilizer = Stabilizer()
    stabilizer.apply(_at(start, 1, 0))
    empty = replace(start, left_hand=None, right_hand=None)
    skipped = stabilizer.apply(_at(empty, 2, 33, hand_observed=False)).filtered
    assert skipped.left_hand is skipped.right_hand is None
    assert stabilizer.hands["left"].last_ms == 0
    stabilizer.apply(_at(empty, 3, 66))
    assert stabilizer.hands["left"].last_ms is None
    reacquired = stabilizer.apply(_at(start, 4, 99)).filtered
    assert _finger(reacquired.left_hand).position == pytest.approx(_finger(start.left_hand).position)
    stale = replace(_at(start, 5, 132), left_hand=start.left_hand)
    assert stabilizer.apply(stale).filtered.left_hand is None


def test_performance_hand_recovery_preserves_filter_state_only_for_a_brief_gap():
    current = reconstruct(pose(left=hand("left")))
    empty = replace(current, left_hand=None)
    stabilizer = Stabilizer(hand_recovery_ms=220)
    stabilizer.apply(_at(current, 1, 0))
    assert stabilizer.apply(_at(empty, 2, 90)).filtered.left_hand is None
    assert stabilizer.hands["left"].last_ms == 0
    assert stabilizer.apply(_at(current, 3, 180)).filtered.left_hand is not None
    assert stabilizer.apply(_at(empty, 4, 415)).filtered.left_hand is None
    assert stabilizer.hands["left"].last_ms is None


def test_partial_then_full_tracking_loss_discards_filter_history():
    first = reconstruct(pose(left=hand("left")))
    partial = reconstruct(pose(tuple(point for point in body() if point.id != 15), left=hand("left")))
    moved = reconstruct(pose(body({**NEUTRAL, 15: (.27, 0., .1)}), left=hand("left")))
    stabilizer = Stabilizer()
    stabilizer.apply(_at(first, 1, 0))
    current = stabilizer.apply(_at(partial, 2, 33)).filtered
    assert _joints(current)[15] is None and current.left_hand is not None and not current.left_hand.aligned
    restored = stabilizer.apply(_at(moved, 3, 66)).filtered
    assert _joints(restored)[15] == _joints(moved)[15]
    lost = reconstruct(pose(tracking="no_person"))
    assert not stabilizer.apply(_at(lost, 4, 99)).filtered.bones
    assert _joints(stabilizer.apply(_at(first, 5, 132)).filtered) == _joints(first)


def test_calibrated_lengths_reduce_error_with_a_bounded_direction_preserving_correction():
    neutral = reconstruct(pose(left=hand("left")))
    measurement = calibrate(neutral)
    developed = reconstruct(pose(body({**NEUTRAL, 13: (.22, .17, .04)}), left=hand("left")))
    stabilizer = Stabilizer(bones=True)
    stabilizer.calibration = measurement
    result = stabilizer.apply(developed)
    assert result.bone_reference == "calibrated" and result.corrected_bones > 0
    reference = next(length for a, b, length in measurement.limb_segments_m if (a, b) == (11, 13))
    original, adjusted = _joints(result.raw), _joints(result.filtered)
    first, after = dist(original[11], original[13]), dist(adjusted[11], adjusted[13])
    assert abs(after - reference) < abs(first - reference)
    assert abs(after - first) <= .081 * first
    assert np.cross(sub(original[13], original[11]), sub(adjusted[13], adjusted[11])) == pytest.approx([0., 0., 0.], abs=1e-8)
    assert _finger(result.filtered.left_hand, 0).position == adjusted[15]
    assert _joints(developed)[13] == original[13]


def test_length_learning_is_confidence_gated_and_preset_changes_seed_from_current_input():
    base = reconstruct(pose())
    weak = replace(base, body=tuple(replace(joint, visibility=.6) if joint.id == 13 else joint for joint in base.body))
    stabilizer = Stabilizer(bones=True)
    for i in range(12):
        stabilizer.apply(_at(weak, i, i * 33))
    assert (11, 13) not in stabilizer._estimated
    for i in range(12, 24):
        result = stabilizer.apply(_at(base, i, i * 33))
    assert result.bone_reference == "estimated" and (11, 13) in stabilizer._estimated
    moved = reconstruct(pose(body({**NEUTRAL, 13: (.22, .17, 0.)})))
    stabilizer.set_preset("off")
    raw = _at(moved, 24, 800)
    assert stabilizer.apply(raw).filtered is raw
    stabilizer.set_preset("stable")
    assert not stabilizer._estimated
    assert _joints(stabilizer.apply(_at(moved, 25, 833)).filtered) == _joints(moved)


def test_degenerate_segment_is_safe_and_reordered_frame_resets():
    original = reconstruct(pose())
    developed = reconstruct(pose(body({**NEUTRAL, 13: NEUTRAL[11]})))
    pipeline = Stabilizer(bones=True)
    pipeline.calibration = calibrate(original)
    result = pipeline.apply(_at(developed, 3, 90))
    assert (11, 13) not in {(bone.parent, bone.child) for bone in result.filtered.bones}
    older = _at(original, 2, 60)
    assert pipeline.apply(older).filtered is older
    assert pipeline.body.last_ms is None


def synthetic_comparison():
    """Run a repeatable, jointly timestamped stationary, slow, and fast body/finger sequence."""
    rng = np.random.default_rng(335)
    streams = {name: Stabilizer(name, bones=True) for name in SMOOTHING}
    series = {name: [] for name in ("raw", *streams)}
    timings = {name: [] for name in streams}
    truth = []
    for i in range(360):
        ms = 33 * i
        if i < 120:
            rise, curl = 0., 0.
        elif i < 250:
            phase = 2 * pi * .6 * (i - 120) * .033
            rise, curl = .24 * sin(phase), .55 * sin(phase)
        else:
            phase = 2 * pi * 2.3 * (i - 250) * .033
            rise, curl = .68 * sin(phase), 1.05 * sin(phase)
        points = dict(NEUTRAL)
        points[13] = (.22, .50 - .25 * cos(rise), .25 * sin(rise))
        points[15] = (.23, points[13][1] - .25 * cos(1.4 * rise), points[13][2] + .25 * sin(1.4 * rise))
        truth.append(points[15][2])
        for id_ in (11, 13, 15, 16, 25, 27):
            points[id_] = add(points[id_], tuple(rng.normal(0, .006, 3)))
        left = hand("left", i, ms)
        joints = []
        hinge = next(joint.world for joint in left.landmarks if joint.id == 6)
        for joint in left.landmarks:
            world = joint.world
            if joint.id in (7, 8):
                x, y, z = sub(world, hinge)
                world = add(hinge, (x * cos(curl) - z * sin(curl), y, x * sin(curl) + z * cos(curl)))
                world = add(world, tuple(rng.normal(0, .0015, 3)))
            joints.append(replace(joint, world=world))
        frame = reconstruct(replace(pose(body(points), left=replace(left, landmarks=tuple(joints))), seq=i, t_ms=ms))
        series["raw"].append(frame)
        for name, stabilizer in streams.items():
            pair = stabilizer.apply(frame)
            series[name].append(pair.filtered)
            timings[name].append(pair.filter_ms + pair.bone_ms)

    rows = {}
    for name, output in series.items():
        wrists = np.array([_joints(frame)[15] for frame in output])
        tips = np.array([_finger(frame.left_hand).wrist_relative for frame in output])
        joint_angles = [frame.angles["left_elbow"].degrees for frame in output[30:120]]
        lengths = [dist(_joints(frame)[13], _joints(frame)[15]) for frame in output[30:120]]
        max_lag = 10
        ref = np.array(truth[130:250 - max_lag])
        lag = min(range(max_lag + 1), key=lambda shift: np.mean((wrists[130 + shift:250 - max_lag + shift, 2] - ref)**2))
        rows[name] = {
            "stationary_wrist_rms_mm": round(float(1000 * np.linalg.norm(np.std(wrists[30:120], axis=0))), 2),
            "stationary_finger_rms_mm": round(float(1000 * np.linalg.norm(np.std(tips[30:120], axis=0))), 2),
            "forearm_sd_mm": round(float(np.std(lengths) * 1000), 2),
            "elbow_sd_deg": round(float(np.std(joint_angles)), 2),
            "max_wrist_anchor_error_mm": round(1000 * max(dist(_finger(frame.left_hand, 0).position, _joints(frame)[15]) for frame in output), 6),
            "slow_lag_ms": lag * 33,
            "fast_wrist_span_mm": round(float(1000 * np.ptp(wrists[263:, 2])), 2),
            "fast_finger_span_mm": round(float(1000 * np.ptp(tips[263:, 2])), 2),
            "stabilization_ms_p50_p95": np.round(np.percentile(timings[name], (50, 95)), 3).tolist() if name in timings else None,
        }
    return rows


if __name__ == "__main__":
    import json

    print(json.dumps(synthetic_comparison(), indent=2))
