from math import cos, hypot, isfinite, pi, sin

import cv2
import numpy as np

from .geometry import add, cross, dot, scaled, sub
from .overlay import Overlay, fit_viewport
from .pose import XYZ
from .skeleton import SkeletonFrame


class SkeletonViewer:
    def __init__(self):
        self.hands = True
        self.selected: tuple[str, int] | None = None
        self._hits: dict[tuple[str, int], tuple[int, int]] = {}
        self._panel = (0, 0, 0)
        self._drag = None
        self.reset()

    def reset(self):
        self.target: XYZ = (0., -.14, 0.)
        self.distance = 2.55
        self.view("7")

    def view(self, key: str):
        self.yaw, self.pitch = {"4": (0., 0.), "5": (pi / 2, 0.), "6": (pi, 0.), "7": (.55, .19)}[key]

    def zoom(self, factor: float):
        self.distance = min(8., max(.45, self.distance * factor))

    def _axes(self) -> tuple[XYZ, XYZ, XYZ]:
        outward = sin(self.yaw) * cos(self.pitch), sin(self.pitch), cos(self.yaw) * cos(self.pitch)
        right = cos(self.yaw), 0., -sin(self.yaw)
        return outward, right, cross(outward, right)

    def mouse(self, event, x, y, flags, _data):
        panel_x, panel_width, panel_height = self._panel
        inside = panel_x <= x < panel_x + panel_width and 0 <= y < panel_height
        if event == cv2.EVENT_MOUSEWHEEL and inside:
            delta = (flags >> 16) & 0xFFFF
            if delta:
                self.zoom(1.15 if delta >= 0x8000 else 1 / 1.15)
        if event in (cv2.EVENT_LBUTTONDOWN, cv2.EVENT_RBUTTONDOWN) and inside:
            self._drag = (event, x, y, False)
        elif event == cv2.EVENT_MOUSEMOVE and self._drag is not None:
            button, old_x, old_y, moved = self._drag
            dx, dy = x - old_x, y - old_y
            if not moved and hypot(dx, dy) < 3:
                return
            if button == cv2.EVENT_LBUTTONDOWN:
                self.yaw -= dx * .009
                self.pitch = min(1.48, max(-1.48, self.pitch + dy * .009))
            else:
                _, right, up = self._axes()
                step = self.distance / max(1, min(panel_width, panel_height) * .95)
                self.target = add(self.target, add(scaled(right, -dx * step), scaled(up, dy * step)))
            self._drag = (button, x, y, True)
        elif event in (cv2.EVENT_LBUTTONUP, cv2.EVENT_RBUTTONUP) and self._drag is not None:
            button, _, _, moved = self._drag
            self._drag = None
            if inside and button == cv2.EVENT_LBUTTONDOWN and not moved:
                nearest = min(self._hits, key=lambda id_: hypot(self._hits[id_][0] - x, self._hits[id_][1] - y), default=None)
                self.selected = nearest if nearest is not None and hypot(self._hits[nearest][0] - x, self._hits[nearest][1] - y) <= 14 else None

    def render(self, camera_image, frame: SkeletonFrame, style: Overlay, width: int, height: int, notice: str = ""):
        if min(width, height) <= 0:
            height, width = camera_image.shape[:2]
            width *= 2
        split = max(1, width // 2)
        panel_width = max(1, width - split)
        self._panel = (split, panel_width, height)
        panel = np.full((height, panel_width, 3), (27, 25, 24), np.uint8)
        self._hits.clear()
        outward, right, up = self._axes()
        eye = add(self.target, scaled(outward, self.distance))
        focal = .95 * min(panel_width, height)

        def project(position: XYZ | None):
            if position is None:
                return None
            delta = sub(position, eye)
            depth = -dot(delta, outward)
            if not isfinite(depth) or depth <= .08:
                return None
            x = panel_width * .5 + focal * dot(delta, right) / depth
            y = height * .5 - focal * dot(delta, up) / depth
            return (round(x), round(y)) if abs(x) < 100_000 and abs(y) < 100_000 else None

        def line(a, b, color, thickness=1):
            if a is not None and b is not None:
                cv2.line(panel, a, b, color, thickness, cv2.LINE_AA)

        for tick in range(-5, 6):
            m = tick * .25
            line(project((m, -.9, -1.25)), project((m, -.9, 1.25)), (56, 54, 51))
            line(project((-1.25, -.9, m)), project((1.25, -.9, m)), (56, 54, 51))
        zero = project((0., 0., 0.))
        for label, endpoint, color in (("X", (.22, 0., 0.), (85, 95, 232)), ("Y", (0., .22, 0.), (95, 224, 122)),
                                       ("Z", (0., 0., .22), (240, 168, 85))):
            tip = project(endpoint)
            line(zero, tip, color)
            if tip is not None:
                self._text(panel, label, tip, color)

        groups = []
        if style.body:
            groups.append(("B", frame.body, frame.bones, frame.angles, (252, 221, 50),
                           {"hips": project(frame.hip_center), "shoulders": project(frame.shoulder_center)}))
        if self.hands:
            for ns, hand, color in (("L", frame.left_hand, (90, 232, 100)), ("R", frame.right_hand, (35, 155, 255))):
                if hand is not None:
                    groups.append((ns, hand.joints, hand.bones, hand.angles, color, {}))

        inspection = []
        for ns, joints, bones, angles, color, anchors in groups:
            pixels = {joint.id: project(joint.position) for joint in joints}
            for bone in bones:
                a, b = anchors.get(bone.parent) if isinstance(bone.parent, str) else pixels.get(bone.parent), (
                    anchors.get(bone.child) if isinstance(bone.child, str) else pixels.get(bone.child)
                )
                line(a, b, color, 2 if ns == "B" else 1)
            for joint in joints:
                pixel = pixels[joint.id]
                if pixel is None:
                    continue
                self._hits[ns, joint.id] = pixel[0] + split, pixel[1]
                selected = self.selected == (ns, joint.id)
                confidence = joint.confidence
                tint = color if not style.confidence or confidence is None else tuple(round(c * (.35 + .65 * confidence)) for c in color)
                if style.dots or selected:
                    cv2.circle(panel, pixel, style.dot_size + (3 if selected else 0), (255, 255, 255) if selected else tint, -1, cv2.LINE_AA)
                if style.ids:
                    self._text(panel, f"{ns}{joint.id}", (pixel[0] + 4, pixel[1] - 4), tint)
                if selected and joint.position is not None:
                    x, y, z = joint.position
                    inspection = [f"{ns}{joint.id}  ({x:+.3f}, {y:+.3f}, {z:+.3f}) m"]
                    if confidence is not None:
                        inspection.append(f"Joint confidence {confidence:.0%}")
                    if ns != "B":
                        hand = frame.left_hand if ns == "L" else frame.right_hand
                        if hand is not None:
                            score = hand.handedness_score
                            inspection.append(f"Handedness {score:.0%} | scale {hand.scale:.2f} ({hand.scale_method})" if score is not None
                                              else f"Scale {hand.scale:.2f} ({hand.scale_method})")
                    inspection.extend(f"{name} {angle.degrees:.1f} deg" for name, angle in angles.items() if angle.joint == joint.id)

        rows = [f"3D  |  {frame.tracking.replace('_', ' ')}  |  {frame.reconstruction_ms:.2f} ms"]
        if frame.tracking != "no_person" and frame.hip_center is None:
            rows.append("Both confident hips required")
        if style.confidence:
            visible = sum(joint.valid for joint in frame.body)
            rows.append(f"Body joints {visible}/33  |  L/R wrist anchors "
                        f"{int(frame.left_hand is not None and frame.left_hand.aligned)}/{int(frame.right_hand is not None and frame.right_hand.aligned)}")
        if self.selected is not None:
            rows.extend(inspection or [f"{self.selected[0]}{self.selected[1]} unavailable"])
        if notice:
            rows.append(notice)
        cv2.rectangle(panel, (0, 0), (panel_width, 13 + 17 * len(rows)), (19, 18, 17), -1)
        for i, text in enumerate(rows):
            self._text(panel, text, (12, 20 + 17 * i))
        return np.concatenate((fit_viewport(camera_image, split, height), panel), axis=1)

    @staticmethod
    def _text(panel, text, pixel, color=(230, 231, 231)):
        cv2.putText(panel, text, pixel, cv2.FONT_HERSHEY_SIMPLEX, .43, color, 1, cv2.LINE_AA)
