from dataclasses import dataclass
from math import acos, degrees, hypot, isfinite

from .pose import XYZ


def finite(point: XYZ | None) -> XYZ | None:
    try:
        return point if point is not None and len(point) == 3 and all(isfinite(v) for v in point) else None
    except (TypeError, OverflowError):
        return None


def sub(a: XYZ, b: XYZ) -> XYZ:
    return a[0] - b[0], a[1] - b[1], a[2] - b[2]


def add(a: XYZ, b: XYZ) -> XYZ:
    return a[0] + b[0], a[1] + b[1], a[2] + b[2]


def scaled(a: XYZ, factor: float) -> XYZ:
    return a[0] * factor, a[1] * factor, a[2] * factor


def midpoint(a: XYZ, b: XYZ) -> XYZ:
    return a[0] * .5 + b[0] * .5, a[1] * .5 + b[1] * .5, a[2] * .5 + b[2] * .5


def dot(a: XYZ, b: XYZ) -> float:
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def cross(a: XYZ, b: XYZ) -> XYZ:
    return a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]


def unit(vector: XYZ) -> XYZ | None:
    length = hypot(*vector)
    return scaled(vector, 1 / length) if isfinite(length) and length > 1e-8 else None


def geometric_angle(a: XYZ | None, joint: XYZ | None, b: XYZ | None) -> float | None:
    if a is None or joint is None or b is None:
        return None
    first, second = unit(sub(a, joint)), unit(sub(b, joint))
    if first is None or second is None:
        return None
    return degrees(acos(max(-1.0, min(1.0, dot(first, second)))))


@dataclass(frozen=True, slots=True)
class Basis:
    x: XYZ
    y: XYZ
    z: XYZ


def basis(primary: XYZ, secondary: XYZ, minimum_span: float) -> Basis | None:
    if min(hypot(*primary), hypot(*secondary)) < minimum_span:
        return None
    x, y_hint = unit(primary), unit(secondary)
    if x is None or y_hint is None or abs(dot(x, y_hint)) > .97:
        return None
    z = unit(cross(x, y_hint))
    return Basis(x, cross(z, x), z) if z is not None else None
