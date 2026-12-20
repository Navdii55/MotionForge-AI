from dataclasses import dataclass

import cv2
import mediapipe as mp
import numpy as np

from .pose import PoseFrame, XYZ

RIGHT_BODY = {4, 5, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32}


@dataclass(slots=True)
class Overlay:
    dots: bool = True
    body: bool = True
    ids: bool = False
    confidence: bool = False
    mirrored: bool = False
    fullscreen: bool = False
    dot_size: int = 2
    frame_size: tuple[int, int] | None = None


def display_point(point: XYZ, width: int, height: int, mirrored: bool) -> tuple[int, int] | None:
    x, y, _ = point
    if not (0 <= x <= 1 and 0 <= y <= 1):
        return None
    px = round(x * (width - 1))
    return (width - 1 - px if mirrored else px), round(y * (height - 1))


def fit_viewport(image, width: int, height: int):
    source_h, source_w = image.shape[:2]
    if (width, height) == (source_w, source_h) or min(width, height) <= 0:
        return image
    scale = min(width / source_w, height / source_h)
    w, h = max(1, round(source_w * scale)), max(1, round(source_h * scale))
    resized = cv2.resize(image, (w, h), interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_LINEAR)
    x, y = (width - w) // 2, (height - h) // 2
    if (w, h) == (width, height):
        return resized
    canvas = np.full((height, width, 3), 22, dtype=np.uint8)
    canvas[y:y + h, x:x + w] = resized
    return canvas


def _draw_landmarks(image, landmarks, connections, style, color, prefix, threshold=None):
    height, width = image.shape[:2]
    pixels = {}
    depth = {}
    for point in landmarks:
        if point.image is None or (pixel := display_point(point.image, width, height, style.mirrored)) is None:
            continue
        if threshold is not None and not point.reliable(threshold):
            if style.confidence:
                cv2.circle(image, pixel, style.dot_size + 1, (150, 150, 150), 1, cv2.LINE_AA)
            continue
        pixels[point.id] = pixel
        depth[point.id] = point.image[2]

    edges = [(edge.start, edge.end) for edge in connections if edge.start in pixels and edge.end in pixels]
    if threshold is not None:
        # Farther connections are drawn first using MediaPipe's relative image depth.
        edges.sort(key=lambda edge: depth[edge[0]] + depth[edge[1]], reverse=True)
    for a, b in edges:
        shade = (200, 165, 25) if threshold is not None and a in RIGHT_BODY and b in RIGHT_BODY else color
        cv2.line(image, pixels[a], pixels[b], shade, 1, cv2.LINE_AA)
    for id_, pixel in pixels.items():
        if style.dots:
            cv2.circle(image, pixel, style.dot_size, color, -1, cv2.LINE_AA)
        if style.ids:
            cv2.putText(image, f"{prefix}{id_}", (pixel[0] + 4, pixel[1] - 3),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.31, color, 1, cv2.LINE_AA)


def draw_overlay(bgr, pose: PoseFrame, style: Overlay, threshold: float, rows: list[str], *, hands: bool = True):
    image = cv2.flip(bgr, 1) if style.mirrored else bgr.copy()
    vision = mp.tasks.vision
    if style.body:
        _draw_landmarks(image, pose.landmarks, vision.PoseLandmarksConnections.POSE_LANDMARKS,
                        style, (255, 223, 50), "B", threshold)
    for side, hand, color in (("L", pose.left_hand, (90, 232, 100)), ("R", pose.right_hand, (35, 155, 255))):
        if hands and hand is not None:
            _draw_landmarks(image, hand.landmarks, vision.HandLandmarksConnections.HAND_CONNECTIONS, style, color, side)
    if style.confidence:
        scores = []
        for name, hand in (("L", pose.left_hand), ("R", pose.right_hand)):
            if hand is not None and hand.handedness_score is not None:
                scores.append(f"{name} model {hand.handedness or '?'} {hand.handedness_score:.0%}")
        rows = [*rows, "  ".join(scores) or "Gray rings: low body confidence"]

    if not rows:
        return image
    width = max(cv2.getTextSize(row, cv2.FONT_HERSHEY_SIMPLEX, 0.42, 1)[0][0] for row in rows)
    cv2.rectangle(image, (6, 6), (width + 22, 14 + 17 * len(rows)), (24, 24, 24), -1)
    for line, row in enumerate(rows):
        cv2.putText(image, row, (14, 23 + 17 * line), cv2.FONT_HERSHEY_SIMPLEX, 0.42, (235, 235, 235), 1, cv2.LINE_AA)
    return image
