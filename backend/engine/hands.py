from itertools import product
from math import hypot

from mediapipe.tasks.python.vision import HandLandmarkerResult

from .pose import HandLandmark, HandPose, Landmark, Side, XYZ, _probability, _xyz


def map_hands(result: HandLandmarkerResult) -> tuple[HandPose, ...]:
    hands = []
    for image, world, categories in zip(result.hand_landmarks, result.hand_world_landmarks, result.handedness, strict=True):
        if len(image) != 21 or len(world) != 21:
            raise ValueError("Expected 21 image and world landmarks per hand.")
        label = categories[0].category_name.lower() if categories and categories[0].category_name else None
        score = _probability(categories[0].score) if categories else None
        landmarks = tuple(HandLandmark(i, _xyz(point), _xyz(world[i])) for i, point in enumerate(image))
        if landmarks[0].image is not None:
            hands.append(HandPose(landmarks, label if label in ("left", "right") else None, score))
    return tuple(hands)


def _distance(a: XYZ, b: XYZ, aspect: float) -> float:
    return hypot(a[0] - b[0], (a[1] - b[1]) * aspect)


class HandAssociator:
    def __init__(self):
        self._recent: dict[Side, tuple[int, XYZ]] = {}

    def assign(
        self, hands: tuple[HandPose, ...], body: tuple[Landmark, ...], t_ms: int, aspect: float, threshold: float,
    ) -> tuple[HandPose | None, HandPose | None]:
        body_by_id = {point.id: point for point in body}
        hand_wrists = [next((point.image for point in hand.landmarks if point.id == 0), None) for hand in hands]
        scores = []
        for side, wrist_id in (("left", 15), ("right", 16)):
            joint = body_by_id.get(wrist_id)
            wrist = joint.image if joint is not None and joint.reliable(threshold) else None
            recent = self._recent.get(side)
            prior = recent[1] if recent and 0 < t_ms - recent[0] <= 180 else None
            costs = [0.26]
            for hand, point in zip(hands, hand_wrists, strict=True):
                if point is None:
                    costs.append(float("inf"))
                    continue
                distance = _distance(point, wrist, aspect) if wrist is not None else None
                continuity = _distance(point, prior, aspect) if prior is not None else 1.0
                agrees = hand.handedness == side
                if distance is not None and distance <= 0.24:
                    cost = distance + min(continuity, 0.20) * 0.22
                    cost += 0 if agrees else 0.055 * (hand.handedness_score or 0)
                elif distance is None and (agrees or continuity < 0.10):
                    cost = 0.12 + min(continuity, 0.20) * 0.35 + (0 if agrees else 0.05)
                else:
                    cost = float("inf")
                costs.append(cost)
            scores.append(costs)

        left, right = min(
            ((a, b) for a, b in product(range(len(hands) + 1), repeat=2) if a == 0 or a != b),
            key=lambda pair: scores[0][pair[0]] + scores[1][pair[1]],
        )
        selected = [hands[i - 1] if i else None for i in (left, right)]
        for side, index in (("left", left), ("right", right)):
            if index and (wrist := hand_wrists[index - 1]) is not None:
                self._recent[side] = (t_ms, wrist)
        return selected[0], selected[1]
