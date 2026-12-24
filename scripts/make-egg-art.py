"""Draws the egg, splat, drip and yolk sprites in assets/effects from plain maths. No outside artwork is used.

Run from the project folder:  python3 scripts/make-egg-art.py [output folder]
Needs Python 3 with Pillow and numpy. This is a drawing tool, not part of the app.
"""
import os
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image

NAVY = (20, 33, 77)
WHITE = (255, 255, 255)
SHELL, SHELL_SHADE = (255, 240, 208), (244, 205, 146)
SPECKLE = (222, 164, 98)
EGG_WHITE, EGG_WHITE_SHADE = (255, 253, 246), (214, 226, 240)
YOLK, YOLK_SHADE, YOLK_SHINE = (255, 196, 32), (245, 147, 18), (255, 236, 150)
SUPERSAMPLE = 6
# 36 x 44 becomes 63 x 77 dp, and 48 x 36 becomes 72 x 54 dp
EGG_ZOOM, SPLAT_ZOOM = 1.75, 1.5


class Canvas:
    """Shapes are placed on a small grid; `zoom` turns grid units into dp, the size on the phone at 1x."""

    def __init__(self, width, height, zoom, scale):
        k = zoom * scale * SUPERSAMPLE
        rows, columns = (round(side * zoom * scale) * SUPERSAMPLE for side in (height, width))
        ys, xs = np.mgrid[0:rows, 0:columns]
        self.x, self.y = (xs + 0.5) / k, (ys + 0.5) / k
        self.rgb = np.zeros((rows, columns, 3))
        self.alpha = np.zeros((rows, columns))

    def fill(self, inside, color):
        self.rgb[inside] = color
        self.alpha[inside] = 1

    def image(self):
        h, w = self.alpha.shape
        s = SUPERSAMPLE
        blocks = lambda a: a.reshape(h // s, s, w // s, s, -1).mean(axis=(1, 3))
        alpha = blocks(self.alpha)
        rgb = blocks(self.rgb * self.alpha[..., None]) / np.maximum(alpha, 1e-6)
        return Image.fromarray(np.dstack([rgb, alpha * 255]).round().astype(np.uint8), "RGBA")


# Distances to a shape's edge: negative inside, positive outside
def circle(c, x, y, r):
    return np.hypot(c.x - x, c.y - y) - r


def oval(c, x, y, rx, ry, degrees=0):
    a = np.radians(degrees)
    dx, dy = c.x - x, c.y - y
    u, v = dx * np.cos(a) + dy * np.sin(a), dy * np.cos(a) - dx * np.sin(a)
    return (np.hypot(u / rx, v / ry) - 1) * min(rx, ry)


def capsule(c, x1, y1, x2, y2, r1, r2=None):
    r2 = r1 if r2 is None else r2
    dx, dy = x2 - x1, y2 - y1
    t = np.clip(((c.x - x1) * dx + (c.y - y1) * dy) / (dx * dx + dy * dy), 0, 1)
    return np.hypot(c.x - x1 - t * dx, c.y - y1 - t * dy) - (r1 + (r2 - r1) * t)


def egg_shape(c, x, y, rx, ry, taper=0.16):
    """An oval that is narrower at the top than at the bottom."""
    dx, dy = c.x - x, c.y - y
    lean = 1 + taper * np.clip(dy / ry, -1.3, 1.3)
    u, v = dx / (rx * lean), dy / ry
    f = np.hypot(u, v)
    # Dividing by the slope turns this into an even distance, so the outline has one thickness
    slope = np.hypot(u / (rx * lean), v / ry) / np.maximum(f, 1e-6)
    return (f - 1) / np.maximum(slope, 1e-6)


def melt(shapes, softness):
    """Joins shapes with rounded inner corners, like a liquid."""
    out = shapes[0]
    for d in shapes[1:]:
        h = np.clip(0.5 + 0.5 * (d - out) / softness, 0, 1)
        out = d * (1 - h) + out * h - softness * h * (1 - h)
    return out


def draw_egg(scale):
    c = Canvas(36, 44, EGG_ZOOM, scale)
    body = egg_shape(c, 18, 22, 13.4, 18.4)
    c.fill(body < 2.4, NAVY)
    c.fill(body < 0, SHELL)
    c.fill((body < 0) & (egg_shape(c, 15.6, 19.4, 13.8, 18.6) > 0), SHELL_SHADE)
    for x, y, r in ((23.6, 11.6, 1.25), (26.2, 16.6, 0.9), (9.4, 31.4, 1.2), (13.6, 35.2, 0.85), (25.6, 33.2, 1.1)):
        c.fill(circle(c, x, y, r) < 0, SPECKLE)
    c.fill(capsule(c, 11.6, 16.0, 14.4, 11.0, 1.35) < 0, WHITE)
    # Cheeky face: slanted brows, bright eyes and a grin
    for side in (-1, 1):
        c.fill(oval(c, 18 + side * 4.9, 22.6, 2.25, 3.0) < 0, NAVY)
        c.fill(circle(c, 18 + side * 4.9 - 0.6, 21.5, 0.85) < 0, WHITE)
        c.fill(capsule(c, 18 + side * 2.6, 18.6, 18 + side * 7.5, 16.9, 0.95) < 0, NAVY)
    mouth = np.maximum(circle(c, 18, 27.4, 4.3), 27.5 - c.y)
    c.fill(mouth < 0, NAVY)
    c.fill((mouth < -1.0) & (c.y < 29.4), WHITE)
    return c.image()


# The splat, drip and yolk share one 48 x 36 box, so the app can simply stack them. The yolk sits right of
# the middle because the box reaches further out on the left of the avatar.
YOLK_X, YOLK_Y = 25.5, 15.5

# Arms of the splat: direction in degrees (0 = right, 90 = down), reach, thickness, blob at the end
SPLAT_ARMS = (
    (-112, 13.2, 2.4, 2.4),
    (-78, 11.6, 2.8, 2.2),
    (-40, 16.8, 1.7, 2.5),
    (-9, 18.4, 2.7, 2.6),
    (22, 17.0, 1.7, 2.2),
    (47, 17.4, 2.4, 2.6),
    (112, 14.0, 2.6, 2.7),
    (139, 21.0, 2.2, 2.8),
    (166, 18.6, 1.7, 2.2),
    (186, 21.4, 2.7, 2.7),
    (211, 21.2, 1.8, 2.3),
)
DROPS = ((45.6, 4.4, 1.0), (4.6, 28.2, 1.2), (44.4, 31.4, 1.1), (2.4, 9.8, 0.9))


def splat_body(c, cx, cy):
    parts = [oval(c, cx - 1.5, cy, 13.2, 9.4)]
    for degrees, reach, thick, blob in SPLAT_ARMS:
        a = np.radians(degrees)
        ex, ey = cx + reach * np.cos(a), cy + reach * np.sin(a)
        parts.append(melt([capsule(c, cx, cy, ex, ey, thick + 1.6, thick - 0.6), circle(c, ex, ey, blob)], 1.5))
    return melt(parts, 2.2)


def draw_splat(scale):
    c = Canvas(48, 36, SPLAT_ZOOM, scale)
    white = splat_body(c, YOLK_X, YOLK_Y + 0.5)
    for x, y, r in DROPS:
        white = np.minimum(white, circle(c, x, y, r))
    c.fill(white < 1.35, NAVY)
    c.fill(white < 0, EGG_WHITE)
    body = splat_body(c, YOLK_X, YOLK_Y + 0.5)
    c.fill((body < 0) & (splat_body(c, YOLK_X - 0.8, YOLK_Y - 0.6) > 0), EGG_WHITE_SHADE)
    return c.image()


def drip_body(c, x, y):
    """Yolk running down in uneven strands. The top ends are hidden behind the yolk."""
    strands = ((-4.4, 31.8, 2.7, 2.8), (2.6, 24.2, 2.0, 1.9), (7.4, 28.4, 1.9, 2.3))
    return melt([capsule(c, YOLK_X + x + dx, YOLK_Y + y, YOLK_X + x + dx, y + end, r1, r2)
                 for dx, end, r1, r2 in strands], 2.6)


def draw_drip(scale):
    c = Canvas(48, 36, SPLAT_ZOOM, scale)
    body = drip_body(c, 0, 0)
    c.fill(body < 1.15, NAVY)
    c.fill(body < 0, YOLK)
    c.fill((body < 0) & (drip_body(c, -0.8, -0.7) > 0), YOLK_SHADE)
    c.fill(capsule(c, YOLK_X - 5.4, 28.6, YOLK_X - 5.4, 31.4, 0.65) < 0, WHITE)
    return c.image()


def yolk_body(c, x, y):
    x, y = YOLK_X + x, YOLK_Y + y
    lumps = (oval(c, x - 1.6, y - 0.4, 8.0, 5.9), circle(c, x + 6.6, y + 1.6, 4.0), circle(c, x + 4.2, y - 4.6, 3.0),
             circle(c, x - 7.4, y + 2.4, 3.2))
    # Splashes of yolk on the white
    return np.minimum(melt(lumps, 2.6), np.minimum(circle(c, x + 13.6, y - 2.6, 1.3), circle(c, x - 13.4, y - 3.4, 1.5)))


def draw_yolk(scale):
    c = Canvas(48, 36, SPLAT_ZOOM, scale)
    body = yolk_body(c, 0, 0)
    c.fill(body < 1.15, NAVY)
    c.fill(body < 0, YOLK)
    c.fill((body < 0) & (yolk_body(c, -0.9, -1.0) > 0), YOLK_SHADE)
    # No outline and no shade where the drips flow out, so yolk and drips are one shape
    flow = (drip_body(c, 0, 0) < 0) & (c.y > YOLK_Y) & (body < 1.3)
    c.fill(flow, YOLK)
    c.fill(flow & (drip_body(c, -0.8, -0.7) > 0) & (body > -0.4), YOLK_SHADE)
    c.fill(capsule(c, YOLK_X - 6.4, YOLK_Y - 1.0, YOLK_X - 3.8, YOLK_Y - 3.6, 1.15) < 0, WHITE)
    c.fill(circle(c, YOLK_X - 0.6, YOLK_Y - 4.1, 0.7) < 0, YOLK_SHINE)
    return c.image()


SPRITES = {"egg": draw_egg, "egg_splat": draw_splat, "egg_drip": draw_drip, "egg_yolk": draw_yolk}


def save(job):
    folder, name, scale = job
    path = os.path.join(folder, name + ("" if scale == 1 else f"@{scale}x") + ".png")
    SPRITES[name](scale).save(path, optimize=True)
    return f"{path} {os.path.getsize(path)} bytes"


if __name__ == "__main__":
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join("assets", "effects")
    os.makedirs(out, exist_ok=True)
    with ProcessPoolExecutor(max_workers=3) as pool:
        for line in pool.map(save, [(out, name, scale) for name in SPRITES for scale in (1, 2, 3, 4)]):
            print(line)
