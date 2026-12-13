"""Check the stationary furniture in both showroom films after encoding.

Optional, read-only diagnostic. Run from the repository root with OpenCV and
NumPy installed. The sampling rectangles refer to this particular composition.
"""
import sys
from pathlib import Path

import cv2 as cv
import numpy as np


# (left, top, right, bottom, feature budget) on the original 1776 x 888 plate.
REGIONS = [
    (1345, 624, 1478, 685, 22),  # table top
    (1386, 697, 1462, 780, 16),  # pedestal
    (1510, 551, 1620, 701, 22),  # chair seat
    (1590, 465, 1642, 535, 9),   # chair back
    (1580, 160, 1630, 402, 10),  # curtain
    (1240, 798, 1570, 824, 14),  # rug
]


def features(image):
    height, width = image.shape
    if (width, height) not in [(1776, 888), (900, 754)]:
        raise ValueError(f"Unknown crop {width} x {height}")
    crop = 716 if width == 900 else 0
    scale = width / (1776 - crop)
    points = []
    for left, top, right, bottom, count in REGIONS:
        mask = np.zeros_like(image)
        x, x2 = int((left - crop) * scale), int((right - crop) * scale)
        y, y2 = int(top * scale), int(bottom * scale)
        mask[y:y2, x:x2] = 255
        corners = cv.goodFeaturesToTrack(image, count, 0.014, 9, mask=mask)
        if corners is None:
            raise ValueError(f"No features near {x}, {y}")
        points.extend(corners.reshape(-1, 2))
    return np.float32(points)


def residuals(origin, observed):
    # Only a common translation and a single zoom are allowed. A fit with
    # separate X/Y scales or a homography could hide the distortion under test.
    for _ in range(3):
        if len(origin) < 10:
            raise ValueError("Too few reliable correspondences")
        a = origin - origin.mean(axis=0)
        b = observed - observed.mean(axis=0)
        zoom = (a * b).sum() / (a * a).sum()
        delta = np.linalg.norm(a * zoom - b, axis=1)
        keep = delta <= max(np.median(delta) * 4, 1.5)
        origin, observed = origin[keep], observed[keep]
    return np.median(delta), np.percentile(delta, 95), len(delta)


def measure(path):
    stream = cv.VideoCapture(str(path))
    try:
        ok, image = stream.read()
        if not ok or stream.get(cv.CAP_PROP_FPS) != 60:
            raise ValueError(f"Expected a readable 60 fps film at {path}")
        first = cv.cvtColor(image, cv.COLOR_BGR2GRAY)
        height, width = first.shape
        origin = features(first)
        position = origin.copy()
        stats = []
        while True:
            ok, image = stream.read()
            if not ok:
                break
            # Refit against the first frame to avoid accumulated tracking drift.
            gray = cv.cvtColor(image, cv.COLOR_BGR2GRAY)
            position, status, error = cv.calcOpticalFlowPyrLK(
                first, gray, origin, position, winSize=(19, 19), maxLevel=1,
                flags=cv.OPTFLOW_USE_INITIAL_FLOW,
            )
            valid = ((status.ravel() > 0) & (error.ravel() < 15)
                     & (position[:, 0] < width - 12) & (position[:, 1] < height - 12))
            stats.append(residuals(origin[valid], position[valid]))
    finally:
        stream.release()
    frames = len(stats) + 1
    if frames != 780:
        raise ValueError(f"Expected 780 frames, got {frames}")
    medians, tails, counts = np.asarray(stats).T
    print(f"{path}: {frames} frames, at least {int(counts.min())}/{len(origin)} points. "
          f"Median {np.median(medians):.3f} px, worst median {medians.max():.3f} px, "
          f"worst p95 {tails.max():.3f} px.")
    return counts.min() >= len(origin) * 0.8 and medians.max() < 0.75 and tails.max() < 1.5


if __name__ == "__main__":
    cv.setNumThreads(2)
    root = Path(__file__).resolve().parents[2] / "public" / "interiors"
    films = sys.argv[1:] or [root / "showroom.mp4", root / "showroom-mobile.mp4"]
    results = [measure(path) for path in films]
    if not all(results):
        sys.exit("Check foreground movement and feature coverage.")
