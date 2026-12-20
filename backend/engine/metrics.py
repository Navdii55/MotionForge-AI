from collections import deque
from time import perf_counter, process_time

import numpy as np

from .capture import CaptureFrame
from .pose import PoseFrame
from .skeleton import SkeletonFrame


class RunMetrics:
    def __init__(self):
        self.count = self.tracked = self.hand_frames = self.two_hands = 0
        self.first_seq = self.first_ms = self.first_wall = self.first_cpu = 0
        self.capture_fps = self.processed_fps = self.cpu_percent = 0.0
        self.dropped = 0
        self.body = deque(maxlen=600)
        self.hand = deque(maxlen=600)
        self.processing = deque(maxlen=600)
        self.reconstruction = deque(maxlen=600)
        self.render = deque(maxlen=600)
        self.both_aligned = 0

    def add(self, frame: CaptureFrame, pose: PoseFrame, skeleton: SkeletonFrame | None = None, render_ms: float | None = None) -> None:
        wall, cpu = perf_counter(), process_time()
        if self.count == 0:
            self.first_seq, self.first_ms, self.first_wall, self.first_cpu = frame.seq, frame.t_ms, wall, cpu
        else:
            elapsed = max(wall - self.first_wall, 1e-9)
            self.processed_fps = self.count / elapsed
            self.cpu_percent = (cpu - self.first_cpu) / elapsed * 100
            if frame.captured_at is not None:
                self.capture_fps = (frame.seq - self.first_seq) * 1000 / max(frame.t_ms - self.first_ms, 1)
            self.dropped = frame.seq - self.first_seq - self.count
        self.count += 1
        self.tracked += pose.tracking != "no_person"
        self.hand_frames += pose.left_hand is not None or pose.right_hand is not None
        self.two_hands += pose.left_hand is not None and pose.right_hand is not None
        self.body.append(pose.metrics.inference_ms)
        if pose.metrics.hand_ms is not None:
            self.hand.append(pose.metrics.hand_ms)
        if pose.metrics.processing_ms is not None:
            self.processing.append(pose.metrics.processing_ms)
        if skeleton is not None:
            self.reconstruction.append(skeleton.reconstruction_ms)
            self.both_aligned += bool(skeleton.left_hand and skeleton.left_hand.aligned
                                      and skeleton.right_hand and skeleton.right_hand.aligned)
        if render_ms is not None:
            self.render.append(render_ms)

    def summary(self) -> dict:
        def latency(samples):
            if not samples:
                return None
            p50, p95 = np.percentile(samples, [50, 95])
            return {"p50": round(float(p50), 1), "p95": round(float(p95), 1), "n": len(samples)}

        result = {
            "frames": self.count, "body_detected": self.tracked, "hands_detected": self.hand_frames,
            "two_hands_detected": self.two_hands, "capture_fps": round(self.capture_fps, 1) if self.processing else None,
            "processed_fps": round(self.processed_fps, 1), "dropped": self.dropped,
            "body_ms": latency(self.body), "hand_ms": latency(self.hand), "processing_ms": latency(self.processing),
            "process_cpu_pct": round(self.cpu_percent, 1),
        }
        if self.reconstruction:
            result.update(reconstruction_ms=latency(self.reconstruction), render_ms=latency(self.render),
                          both_hands_aligned=self.both_aligned)
        return result
