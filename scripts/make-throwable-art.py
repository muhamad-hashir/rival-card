"""Draws the sprites of all table throwables in assets/effects from plain maths. No outside artwork is used.

Run from the project folder:  python3 scripts/make-throwable-art.py [output folder] [sprite names...]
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

    def fill(self, inside, color, alpha=1):
        self.rgb[inside] = color
        self.alpha[inside] = alpha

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


def polygon(c, points):
    """Straight-edged shape through the given corners."""
    nearest = np.full(c.x.shape, np.inf)
    inside = np.zeros(c.x.shape, bool)
    for (x1, y1), (x2, y2) in zip(points, points[1:] + points[:1]):
        dx, dy = x2 - x1, y2 - y1
        t = np.clip(((c.x - x1) * dx + (c.y - y1) * dy) / (dx * dx + dy * dy), 0, 1)
        nearest = np.minimum(nearest, np.hypot(c.x - x1 - t * dx, c.y - y1 - t * dy))
        if y1 != y2:
            inside ^= ((y1 > c.y) != (y2 > c.y)) & (c.x < dx * (c.y - y1) / dy + x1)
    return np.where(inside, -nearest, nearest)


def star_points(x, y, outer, inner, count=5, turn=-90):
    corners = []
    for i in range(count * 2):
        a, r = np.radians(turn + i * 180 / count), inner if i % 2 else outer
        corners.append((x + r * np.cos(a), y + r * np.sin(a)))
    return corners


def strokes(c, lines, r):
    """Thick line through each list of points, with round ends."""
    return np.minimum.reduce([capsule(c, *p, *q, r) for line in lines for p, q in zip(line, line[1:])])


# ---------------------------------------------------------------- Tomato
TOMATO, TOMATO_SHADE, TOMATO_SHINE = (238, 58, 46), (188, 28, 44), (255, 150, 128)
PULP, PULP_SHADE, SEED = (255, 112, 84), (222, 62, 52), (255, 226, 130)
LEAF, LEAF_SHADE = (76, 187, 82), (38, 138, 70)


def tomato_shape(c, x, y):
    return melt([oval(c, x - 6, y, 10.6, 12.6), oval(c, x + 6, y, 10.6, 12.6), oval(c, x, y + 1.2, 10, 12.4)], 3)


def draw_tomato(scale):
    c = Canvas(40, 40, EGG_ZOOM, scale)
    body = tomato_shape(c, 20, 23)
    c.fill(body < 2.3, NAVY)
    c.fill(body < 0, TOMATO)
    c.fill((body < 0) & (tomato_shape(c, 17.8, 20.6) > 0), TOMATO_SHADE)
    c.fill(capsule(c, 7.4, 22.4, 9.4, 17.6, 1.5) < 0, TOMATO_SHINE)
    # Leaves and stem
    leaves = [capsule(c, 20, 10.6, x, y, 2.5, 0.7) for x, y in ((9.4, 12.6), (13.6, 17.2), (20.4, 18.2), (27, 17), (30.8, 12))]
    crown = np.minimum(melt(leaves, 1.4), capsule(c, 20, 10.4, 22.4, 4.4, 1.7, 1.9))
    c.fill(crown < 1.7, NAVY)
    c.fill(crown < 0, LEAF)
    c.fill((crown < 0) & (c.y > 11.4) & (crown > -0.9), LEAF_SHADE)
    # Big happy grin with closed eyes, so it is not the egg in red
    for side in (-1, 1):
        eye = np.maximum(np.abs(circle(c, 20 + side * 6, 25.6, 2.5)) - 0.85, c.y - 25.6)
        c.fill(eye < 0, NAVY)
    mouth = np.maximum(circle(c, 20, 27.4, 5), 27.6 - c.y)
    c.fill(mouth < 0, NAVY)
    c.fill((mouth < -0.9) & (circle(c, 20, 33.2, 3.4) < 0), TOMATO_SHINE)
    return c.image()


TOMATO_ARMS = (
    (-150, 17.0, 3.0, 3.0),
    (-118, 13.4, 2.2, 2.2),
    (-84, 13.0, 3.2, 2.9),
    (-52, 14.6, 2.0, 2.1),
    (-22, 18.2, 3.0, 3.0),
    (8, 17.0, 2.0, 2.0),
    (34, 18.4, 3.2, 3.1),
    (70, 15.6, 2.6, 2.4),
    (104, 16.6, 3.2, 2.7),
    (140, 19.4, 3.0, 3.0),
    (176, 19.6, 2.3, 2.6),
)
TOMATO_DROPS = ((45.2, 16.2, 1.3), (3.4, 5.6, 1.4), (43.8, 3.6, 1.0), (2.8, 26.4, 1.0), (17.4, 33.6, 1.0))


def tomato_body(c, x, y):
    parts = [oval(c, x, y, 14, 9.8)]
    for degrees, reach, thick, blob in TOMATO_ARMS:
        a = np.radians(degrees)
        ex, ey = x + reach * np.cos(a), y + reach * 0.9 * np.sin(a)
        parts.append(melt([capsule(c, x, y, ex, ey, thick + 2, thick - 0.4), circle(c, ex, ey, blob)], 2))
    return melt(parts, 3)


def draw_tomato_splat(scale):
    c = Canvas(48, 36, SPLAT_ZOOM, scale)
    body = tomato_body(c, 24, 17)
    drops = np.minimum.reduce([circle(c, *drop) for drop in TOMATO_DROPS])
    c.fill(np.minimum(body, drops) < 1.35, NAVY)
    c.fill(np.minimum(body, drops) < 0, TOMATO)
    c.fill((body < 0) & (tomato_body(c, 23.1, 16) > 0), TOMATO_SHADE)
    # Juicy pulp and seeds everywhere, so it can only be a tomato
    for x, y, rx, ry, turn in ((12.6, 15, 4.6, 3.3, -20), (36, 19, 4.4, 3.2, 25), (17.4, 9.2, 3.2, 2.2, 10),
                               (12.4, 24.6, 3.4, 2.4, -30), (36.4, 26, 2.8, 2, 30), (29.6, 7.4, 3, 2, -10)):
        c.fill((body < -0.8) & (oval(c, x, y, rx, ry, turn) < 0), PULP)
    for x, y, turn in ((11.2, 14.4, 40), (14.4, 15.8, -30), (35, 18.2, -40), (37.6, 20.2, 30), (17.6, 9.2, 70), (12.2, 24.8, 10),
                       (36.4, 26, 60), (29.8, 7.4, -60), (41, 13.4, 20), (7.4, 19.4, 80)):
        c.fill(oval(c, x, y, 0.75, 1.2, turn) < 0, SEED)
    for x1, y1, x2, y2 in ((9.4, 8.2, 12, 9.6), (38.4, 9.8, 40.4, 10.4)):
        c.fill(capsule(c, x1, y1, x2, y2, 0.8) < 0, TOMATO_SHINE)
    return c.image()


def draw_tomato_pulp(scale):
    """A slice with seeds and its wet trail. Drawn where it ends up; the app slides it down from above."""
    c = Canvas(48, 36, SPLAT_ZOOM, scale)
    x, y = 25, 23.4
    trail = melt([capsule(c, x - 5.4, 10, x - 5.4, y, 1.7, 3), capsule(c, x + 0.8, 7.4, x, y, 1.9, 3.4),
                  capsule(c, x + 6, 11.6, x + 5.4, y, 1.4, 3)], 2)
    c.fill(trail < 0, TOMATO_SHADE)
    rim = melt([oval(c, x, y, 9.8, 8.9), capsule(c, x - 3, y + 5, x - 3.4, y + 9.4, 1.9, 1.7)], 1.6)
    c.fill(rim < 1.25, NAVY)
    c.fill(rim < 0, TOMATO)
    c.fill(oval(c, x, y, 8.1, 7.2) < 0, PULP)
    for i in range(3):
        a = np.radians(-90 + i * 120)
        px, py = x + 4.1 * np.cos(a), y + 3.7 * np.sin(a)
        c.fill(oval(c, px, py, 2.9, 2.35, np.degrees(a) + 90) < 0, PULP_SHADE)
        for side in (-1, 1):
            sx, sy = px - side * 1.25 * np.sin(a), py + side * 1.25 * np.cos(a)
            c.fill(oval(c, sx, sy, 0.62, 0.95, np.degrees(a) + 90) < 0, SEED)
    # The leaves, knocked off
    leaves = [capsule(c, 34.6, 11.6, 34.6 + dx, 11.6 + dy, 1.6, 0.6) for dx, dy in ((-3.8, 1.4), (-1.6, 3.8), (2.6, 3), (4, -0.8), (0.2, -3.6))]
    crown = melt(leaves, 0.9)
    c.fill(crown < 1.1, NAVY)
    c.fill(crown < 0, LEAF)
    return c.image()


# ---------------------------------------------------------------- Chappal
RUBBER, RUBBER_SHADE = (253, 250, 240), (212, 222, 238)
STRAP, STRAP_SHADE, STRAP_SHINE = (38, 150, 243), (18, 98, 204), (150, 214, 255)


def sole_shape(c, x, y):
    return melt([oval(c, x, y - 9.4, 8.6, 9.4), oval(c, x + 0.6, y + 10.2, 6.6, 7.8), capsule(c, x, y - 6, x + 0.5, y + 8, 6.6, 5.6)], 4)


def draw_chappal(scale):
    c = Canvas(30, 46, EGG_ZOOM, scale)
    x, y = 15, 21.6
    # The thick rubber edge shows below the footbed
    edge = np.minimum(sole_shape(c, x, y), sole_shape(c, x + 0.7, y + 2.2))
    c.fill(edge < 2.3, NAVY)
    c.fill(edge < 0, STRAP_SHADE)
    top = sole_shape(c, x, y)
    c.fill(top < 0, RUBBER)
    c.fill((top < 0) & (sole_shape(c, x - 1.6, y - 1.4) > 0), RUBBER_SHADE)
    for dy in (8.6, 11.2, 13.8):
        c.fill(capsule(c, x - 1.8, y + dy, x + 3, y + dy, 0.55) < 0, RUBBER_SHADE)
    straps = melt([capsule(c, x, y - 11.4, x - 6.8, y + 1.6, 1.8, 2.3), capsule(c, x, y - 11.4, x + 7.4, y + 1.6, 1.8, 2.3)], 1.5)
    straps = np.minimum(straps, circle(c, x, y - 12, 2.5))
    c.fill(straps < 1.5, NAVY)
    c.fill(straps < 0, STRAP)
    c.fill(circle(c, x, y - 12, 1.0) < 0, STRAP_SHINE)
    for side in (-1, 1):
        c.fill(capsule(c, x + side * 2.2 - 0.4, y - 7.6, x + side * 5.4 - 0.4, y - 1.4, 0.55) < 0, STRAP_SHINE)
    return c.image()


BURST, BURST_SHADE, LETTERS = (255, 205, 40), (255, 142, 26), (255, 255, 255)
WHACK = {
    "W": (5.8, [[(0, 0), (1.3, 8), (2.9, 3), (4.5, 8), (5.8, 0)]]),
    "H": (4.0, [[(0, 0), (0, 8)], [(4, 0), (4, 8)], [(0, 4), (4, 4)]]),
    "A": (4.6, [[(0, 8), (2.3, 0), (4.6, 8)], [(1, 5.4), (3.6, 5.4)]]),
    "C": (3.8, [[(3.8, 1.2), (2.6, 0), (1.2, 0), (0, 1.6), (0, 6.4), (1.2, 8), (2.6, 8), (3.8, 6.8)]]),
    "K": (3.8, [[(0, 0), (0, 8)], [(3.8, 0), (0, 4.4), (3.8, 8)]]),
    "!": (0.6, [[(0.4, 0), (0.3, 4.9)], [(0.3, 7.8), (0.3, 7.9)]]),
}


def draw_chappal_whack(scale):
    c = Canvas(48, 36, SPLAT_ZOOM, scale)
    cx, cy = 24, 18
    reach = (1, 0.86, 0.95, 0.82, 1, 0.9, 0.84, 0.97, 0.86, 0.95, 0.82, 1, 0.88, 0.94)

    def spikes(rx, ry, inner):
        corners = []
        for i, r in enumerate(reach):
            for part, size in ((0, r), (0.5, inner)):
                a = 2 * np.pi * (i + part) / len(reach) + 0.12
                corners.append((cx + rx * size * np.cos(a), cy + ry * size * np.sin(a)))
        return polygon(c, corners)

    outer = spikes(21.6, 15.8, 0.72)
    c.fill(outer < 1.35, NAVY)
    c.fill(outer < 0, BURST_SHADE)
    c.fill(spikes(18.4, 13.2, 0.76) < 0, BURST)
    lines, x = [], 0
    for letter in "WHACK!":
        width, parts = WHACK[letter]
        lines += [[(x + px, py) for px, py in part] for part in parts]
        x += width + 2.0
    # Leaning upwards to the right, a little bigger at both ends
    tilt = np.radians(-7)

    def place(px, py):
        u, v = px - (x - 2) / 2, (py - 4) * (1.08 + 0.0011 * (px - (x - 2) / 2) ** 2)
        u, v = u * 0.96, v * 0.92
        return cx + u * np.cos(tilt) - v * np.sin(tilt), cy + u * np.sin(tilt) + v * np.cos(tilt)

    text = strokes(c, [[place(*p) for p in line] for line in lines], 0.95)
    c.fill(text < 1.25, NAVY)
    c.fill(text < 0, LETTERS)
    return c.image()


# ---------------------------------------------------------------- Bomb
SHELL_DARK, SHELL_DARKER, SHELL_SHINE = (92, 100, 156), (62, 66, 118), (190, 200, 240)
ROPE, ROPE_SHADE = (240, 200, 140), (198, 144, 84)
SPARK, SPARK_CORE = (255, 214, 64), (255, 255, 240)


def draw_bomb(scale):
    c = Canvas(40, 46, EGG_ZOOM, scale)
    x, y, r = 18.6, 28.6, 14.2
    # The rope is a curve of short pieces
    rope_line = [(24.4 + 7.6 * np.sin(s * 1.9), 12.6 - 7.4 * s - 1.6 * np.sin(s * 3)) for s in np.linspace(0, 1, 9)]
    rope = strokes(c, [rope_line], 1.5)
    c.fill(rope < 1.7, NAVY)
    c.fill(rope < 0, ROPE)
    c.fill((rope < 0) & (np.mod(c.x + c.y * 1.4, 4) < 1.3), ROPE_SHADE)
    neck = capsule(c, 22.2, 17.6, 24.4, 13.2, 3.6)
    ball = circle(c, x, y, r)
    c.fill(np.minimum(ball, neck) < 2.3, NAVY)
    c.fill(neck < 0, SHELL_DARKER)
    c.fill((ball < 1.0) & (neck < 2), NAVY)
    c.fill(ball < 0, SHELL_DARK)
    c.fill((ball < 0) & (circle(c, x - 2.6, y - 2.8, r) > 0), SHELL_DARKER)
    c.fill(capsule(c, x - 9.6, y - 3.2, x - 6.4, y - 8.6, 1.5) < 0, SHELL_SHINE)
    # Goofy: one big eye, one small eye, tongue out
    for ex, ey, er, px, py in ((-4.4, -0.4, 3.9, 0.9, 0.8), (5.0, -0.2, 2.9, -0.7, 0.6)):
        c.fill(circle(c, x + ex, y + ey, er + 0.9) < 0, NAVY)
        c.fill(circle(c, x + ex, y + ey, er) < 0, WHITE)
        c.fill(circle(c, x + ex + px, y + ey + py, er * 0.46) < 0, NAVY)
    smile = np.maximum(np.abs(circle(c, x + 0.4, y + 3.4, 5.2)) - 0.85, y + 5.6 - c.y)
    c.fill(smile < 0, NAVY)
    tongue = capsule(c, x + 2.6, y + 8.2, x + 3.1, y + 9.8, 1.75)
    c.fill(tongue < 0.95, NAVY)
    c.fill(tongue < 0, (255, 128, 150))
    return c.image()


def draw_bomb_spark(scale):
    """A sparkler star, not a flame."""
    c = Canvas(18, 18, SPLAT_ZOOM, scale)
    star = polygon(c, star_points(9, 9, 7.4, 2.9, 6, -80))
    c.fill(star < 1.2, NAVY)
    c.fill(star < 0, SPARK)
    c.fill(polygon(c, star_points(9, 9, 4.4, 1.9, 6, -80)) < 0, SPARK_CORE)
    return c.image()


SMOKE, SMOKE_SHADE, SMOKE_SHINE = (68, 71, 96), (45, 47, 70), (126, 131, 160)
PUFFS = ((11, 21, 7.2), (18.4, 12.4, 7.8), (28.6, 11.4, 7.6), (37.2, 18.6, 7.2), (32, 25.4, 7.4), (20.8, 26, 7.6), (25, 18.6, 9))


def draw_bomb_smoke(scale):
    c = Canvas(48, 36, SPLAT_ZOOM, scale)
    puffs = [circle(c, *puff) for puff in PUFFS]
    drops = [circle(c, 4, 9.6, 2), circle(c, 43.6, 7.2, 2.2), circle(c, 43.6, 30.8, 1.5), circle(c, 5.2, 31.4, 1.3)]
    cloud = np.minimum.reduce(puffs + drops)
    c.fill(cloud < 1.35, NAVY)
    c.fill(cloud < 0, SMOKE)
    # Each puff has its own shade below and shine above, which makes it look round
    for x, y, r in PUFFS:
        puff = circle(c, x, y, r)
        c.fill(puff < 0, SMOKE)
        c.fill((puff < 0) & (circle(c, x - 1.1, y - 1.9, r) > 0), SMOKE_SHADE)
        c.fill((circle(c, x, y, r * 0.72) < 0) & (circle(c, x + 0.8, y + 1.1, r * 0.72) > 0), SMOKE_SHINE)
    return c.image()


SOOT = (34, 34, 54)


def draw_bomb_soot(scale):
    """Goes over any round avatar: see-through soot, dizzy eyes and a wobbly mouth."""
    c = Canvas(40, 40, 1.05, scale)
    disc = circle(c, 20, 20, 19.6)
    c.fill(disc < 0, SOOT, 0.34)
    smudges = melt([capsule(c, 3, 9, 14, 2.6, 4.4, 3.4), circle(c, 33.6, 7.6, 4.8), capsule(c, 36, 24, 34, 32, 4, 4.6),
                    capsule(c, 5, 28, 11, 36, 4.2, 4.6), oval(c, 23, 37.6, 6, 3.2)], 3)
    c.fill((disc < 0) & (smudges < 0), SOOT, 0.8)
    for x, r in ((12.2, 6.6), (27.6, 6.0)):
        y = 17.4
        c.fill(circle(c, x, y, r + 1.5) < 0, NAVY)
        c.fill(circle(c, x, y, r) < 0, WHITE)
        turn = np.mod(np.hypot(c.x - x, c.y - y) - 3.1 * np.arctan2(c.y - y, c.x - x) / (2 * np.pi), 3.1)
        c.fill((circle(c, x, y, r) < 0) & (np.abs(turn - 1.55) < 0.62), NAVY)
    wave = [[(12.4 + i * 1.5, 29.8 + 1.3 * np.sin(i * 1.25)) for i in range(11)]]
    c.fill(strokes(c, wave, 1.9) < 0, NAVY)
    c.fill(strokes(c, wave, 0.85) < 0, WHITE)
    return c.image()


def draw_bomb_stars(scale):
    """Circles above the head."""
    c = Canvas(48, 18, 1.0, scale)
    for x, y, r, turn in ((8, 11.4, 5.4, -100), (24, 7.2, 6.2, -86), (40, 11.4, 5.4, -76)):
        star = polygon(c, star_points(x, y, r, r * 0.5, 5, turn))
        c.fill(star < 1.6, NAVY)
        c.fill(star < 0, BURST)
        c.fill((star < 0) & (c.x - x + (c.y - y) > 1.6), BURST_SHADE)
    return c.image()


# ---------------------------------------------------------------- Ice cube
ICE, ICE_SHADE, ICE_DEEP, ICE_SHINE = (168, 226, 255), (96, 184, 246), (48, 132, 220), (232, 250, 255)
FROST, FROST_SHADE = (222, 246, 255), (120, 200, 248)


def draw_ice(scale):
    c = Canvas(40, 40, EGG_ZOOM, scale)
    top = [(20, 4.6), (34.6, 11.4), (20, 18.4), (5.4, 11.4)]
    front = [(5.4, 11.4), (20, 18.4), (20, 35.4), (6.6, 28.6)]
    side = [(20, 18.4), (34.6, 11.4), (33.4, 28.6), (20, 35.4)]
    cube = polygon(c, [(20, 4.6), (34.6, 11.4), (33.4, 28.6), (20, 35.4), (6.6, 28.6), (5.4, 11.4)])
    # The thickest outline of all items: it flies over a snowy table
    c.fill(cube < 3.6, NAVY)
    c.fill(cube < 0.8, ICE_SHADE)
    c.fill(polygon(c, top) < 0, ICE_SHINE)
    c.fill(polygon(c, front) < 0, ICE)
    c.fill(polygon(c, side) < 0, ICE_SHADE)
    c.fill((polygon(c, side) < 0) & (c.y - 0.5 * (34 - c.x) > 22.4), ICE_DEEP)
    c.fill(strokes(c, [[(6.4, 11.9), (20, 18.4), (33.6, 11.9)], [(20, 18.4), (20, 34.6)]], 0.75) < 0, WHITE)
    c.fill(strokes(c, [[(8.6, 15.8), (8.9, 19.6)]], 1.0) < 0, WHITE)
    # A shivering face over the front edge
    for x, y in ((14.2, 20.6), (25.8, 20.6)):
        c.fill(oval(c, x, y, 2.5, 3.1) < 0, NAVY)
        c.fill(circle(c, x - 0.7, y - 1.1, 0.95) < 0, WHITE)
    teeth = capsule(c, 16.2, 27.4, 23.8, 27.4, 2.5)
    c.fill(teeth < 0, NAVY)
    c.fill((teeth < -0.9) & (np.abs(np.mod(c.x - 16, 2.6) - 1.3) < 0.95), WHITE)
    return c.image()


# Frost and cracks share one 40 x 36 box. The avatar is a circle around (20, 21) that ends just below the box
FROST_X, FROST_Y = 20, 21


def draw_ice_frost(scale):
    c = Canvas(40, 36, 1.25, scale)
    angle = np.degrees(np.arctan2(c.y - FROST_Y, c.x - FROST_X))
    wobble = 0.5 * np.sin(np.radians(angle * 7 + 40)) + 0.35 * np.sin(np.radians(angle * 11))
    r = np.hypot(c.x - FROST_X, c.y - FROST_Y)
    inside = r - (12.6 + wobble)
    # See-through, so the avatar can still be recognised
    c.fill(inside < 0, ICE, 0.26)
    for x in (13.6, 17.4):
        glare = capsule(c, x - 3.4, 27.4, x + 7.2, 15.6, 1.2 if x < 15 else 0.6)
        c.fill((glare < 0) & (inside < 0), WHITE, 0.55)
    parts = [r - (16.4 + wobble * 0.6)]
    # Crystals on the upper half, where there is room around the avatar
    for degrees, reach, half in ((-168, 19.0, 9), (-146, 20.6, 9), (-118, 19.4, 9), (-88, 20.2, 10), (-58, 19.6, 9), (-32, 20.8, 9), (-10, 19.0, 9)):
        point = [(FROST_X + d * np.cos(np.radians(degrees + t)), FROST_Y + d * np.sin(np.radians(degrees + t))) for d, t in ((reach, 0), (13.4, half), (13.4, -half))]
        parts.append(polygon(c, point))
    outer = np.maximum(np.minimum.reduce(parts), c.y - 34.8)
    icicles = [polygon(c, [(x - w, y), (x + w, y), (x + 0.2, y + length)]) for x, y, w, length in ((12.8, 10.2, 1.9, 6.6), (18.6, 8.0, 1.7, 5.0), (24.2, 8.4, 2.0, 7.4), (29.0, 11.6, 1.6, 4.6))]
    ring = np.minimum(np.maximum(outer, -inside), np.minimum.reduce(icicles))
    c.fill((ring < 1.15) & (c.y < 35.9), NAVY)
    c.fill(ring < 0, FROST)
    c.fill((ring < 0) & (np.hypot(c.x - FROST_X + 1.0, c.y - FROST_Y + 1.2) > 15.4 + wobble * 0.5) & (c.y > 17), FROST_SHADE)
    c.fill((ring < -0.2) & (np.abs(inside - 0.9) < 0.55) & (c.y > 12), FROST_SHADE)
    c.fill((strokes(c, [[(7.2, 14.6), (8.8, 11.6)], [(9.9, 10.2), (10.4, 9.7)]], 0.8) < 0) & (ring < 0), WHITE)
    return c.image()


def draw_ice_cracks(scale):
    c = Canvas(40, 36, 1.25, scale)
    lines = [
        [(8.4, 7.6), (13.0, 13.6), (11.8, 17.2), (18.4, 21.0), (17.2, 26.0), (22.4, 34.0)],
        [(18.4, 21.0), (25.0, 18.4), (27.6, 21.2), (35.8, 18.6)],
        [(13.0, 13.6), (18.6, 11.6), (21.4, 5.8)],
        [(17.2, 26.0), (10.6, 28.6), (7.4, 32.0)],
        [(25.0, 18.4), (29.2, 11.0)],
    ]
    crack = strokes(c, lines, 0.5)
    c.fill(crack < 0.75, NAVY)
    c.fill(crack < 0, WHITE)
    return c.image()


def draw_ice_shards(scale):
    c = Canvas(48, 36, SPLAT_ZOOM, scale)
    for x, y, r, turn in ((6.4, 9.6, 3.9, 20), (5.6, 24.4, 3.3, 75), (15.6, 4.6, 3.1, -35), (29.8, 4.8, 3.6, 10), (42.0, 9.8, 3.7, 50),
                          (43.0, 23.6, 3.3, -20), (16.2, 31.0, 3.0, 15), (34.2, 30.6, 3.4, 65)):
        a = np.radians(turn)
        corners = [(x + r * u * np.cos(a) - r * v * np.sin(a), y + r * u * np.sin(a) + r * v * np.cos(a)) for u, v in ((-0.95, -0.35), (0.25, -0.85), (0.95, 0.3), (-0.2, 0.75))]
        shard = polygon(c, corners)
        c.fill(shard < 1.35, NAVY)
        c.fill(shard < 0, FROST)
        c.fill((shard < 0) & ((c.x - x) + (c.y - y) > 0.4), FROST_SHADE)
    return c.image()


# ---------------------------------------------------------------- Toy hammer
TOY, TOY_SHADE, TOY_SHINE = (240, 62, 92), (190, 28, 74), (255, 158, 172)
PLEAT, PLEAT_SHADE = (255, 214, 64), (246, 160, 30)
GRIP, GRIP_SHADE = (56, 176, 250), (24, 116, 214)


def draw_hammer(scale):
    """Squeaky and made of soft plastic. The app turns it around the lower end of the handle."""
    c = Canvas(33, 46, EGG_ZOOM, scale)
    x, y = 16.5, 11.4
    handle = capsule(c, x, y + 4, x, 40.6, 2.1, 2.5)
    c.fill(handle < 2.2, NAVY)
    c.fill(handle < 0, GRIP)
    c.fill((handle < 0) & (c.x > x + 0.6), GRIP_SHADE)
    for dy in (31.6, 34.8, 38.0):
        c.fill((handle < 0) & (np.abs(c.y - dy) < 0.6), WHITE)
    middle = capsule(c, x - 3.6, y, x + 3.6, y, 5.4)
    pleats = [capsule(c, x + side * d, y - h, x + side * d, y + h, 1.5) for side in (-1, 1) for d, h in ((7.4, 5.0), (10.0, 5.8), (12.6, 6.6))]
    head = np.minimum.reduce([middle] + pleats)
    c.fill(head < 2.2, NAVY)
    for pleat in pleats:
        c.fill(pleat < 0.35, PLEAT_SHADE)
        c.fill(pleat < -0.5, PLEAT)
    c.fill(middle < 1.1, NAVY)
    c.fill(middle < 0, TOY)
    c.fill((middle < 0) & (c.y > y + 1.9), TOY_SHADE)
    c.fill(capsule(c, x - 3.8, y - 2.9, x + 2.2, y - 2.9, 0.95) < 0, TOY_SHINE)
    return c.image()


BONK = {
    "B": (4.2, [[(0, 0), (2.6, 0), (3.8, 1.1), (3.8, 2.7), (2.6, 3.8), (0, 3.8)], [(2.6, 3.8), (4.2, 5), (4.2, 6.8), (2.8, 8), (0, 8), (0, 0)]]),
    "O": (4.6, [[(2.3, 0), (0.5, 1.2), (0, 4), (0.5, 6.8), (2.3, 8), (4.1, 6.8), (4.6, 4), (4.1, 1.2), (2.3, 0)]]),
    "N": (4.4, [[(0, 8), (0, 0), (4.4, 8), (4.4, 0)]]),
    "K": WHACK["K"],
    "!": WHACK["!"],
}


def draw_hammer_burst(scale):
    """Round cloud points instead of spikes: soft, and different from the chappal."""
    c = Canvas(48, 36, SPLAT_ZOOM, scale)
    cx, cy = 24, 18
    bumps = [circle(c, cx + 16.4 * np.cos(a), cy + 10.6 * np.sin(a), 4.9) for a in np.linspace(0, 2 * np.pi, 11)[:-1]]
    cloud = np.minimum.reduce(bumps + [oval(c, cx, cy, 17, 11.4)])
    c.fill(cloud < 1.35, NAVY)
    c.fill(cloud < 0, PLEAT)
    c.fill((cloud < 0) & (c.y > cy + 9.4), PLEAT_SHADE)
    lines, x = [], 0
    for letter in "BONK!":
        width, parts = BONK[letter]
        lines += [[(x + px, py) for px, py in part] for part in parts]
        x += width + 2.3
    tilt = np.radians(-6)

    def place(px, py):
        u, v = (px - (x - 2.3) / 2) * 1.06, (py - 4) * 1.16
        return cx + u * np.cos(tilt) - v * np.sin(tilt), cy + u * np.sin(tilt) + v * np.cos(tilt)

    text = strokes(c, [[place(*p) for p in line] for line in lines], 1.05)
    c.fill(text < 1.35, NAVY)
    c.fill(text < 0, LETTERS)
    return c.image()


# ---------------------------------------------------------------- Roses
ROSE, ROSE_SHADE, ROSE_SHINE = (240, 48, 84), (178, 20, 66), (255, 150, 170)
PINK, PINK_SHADE, PINK_SHINE = (255, 128, 168), (226, 72, 128), (255, 206, 222)
PAPER, PAPER_SHADE = (255, 247, 230), (240, 212, 172)
BOW, BOW_SHADE = (255, 205, 40), (246, 150, 30)


def rose_shape(c, x, y, r):
    petals = [circle(c, x + r * 0.42 * np.cos(a), y + r * 0.42 * np.sin(a), r * 0.62) for a in np.radians(np.arange(5) * 72 - 90)]
    return melt(petals, r * 0.12)


def rose(c, x, y, r, color, shade, shine):
    body = rose_shape(c, x, y, r)
    c.fill(body < 2.0, NAVY)
    c.fill(body < 0, color)
    c.fill((body < 0) & (rose_shape(c, x - r * 0.16, y - r * 0.2, r) > 0), shade)
    # Rolled-up petals: a spiral with one more petal edge below it
    turns = [(x + r * (0.06 + 0.085 * a) * np.cos(a * 1.25 - 0.6), y + r * (0.06 + 0.085 * a) * np.sin(a * 1.25 - 0.6)) for a in np.linspace(0, 6.6, 26)]
    c.fill(strokes(c, [turns], 0.62) < 0, shade)
    c.fill(capsule(c, x - r * 0.62, y - r * 0.3, x - r * 0.36, y - r * 0.68, 0.75) < 0, shine)


def draw_roses(scale):
    c = Canvas(40, 46, EGG_ZOOM, scale)
    leaves = [capsule(c, 20, 20, x, y, 3.4, 0.8) for x, y in ((3.4, 21.4), (36.6, 21.4), (9.4, 5.4), (30.6, 5.4))]
    leaf = np.minimum.reduce(leaves)
    c.fill(leaf < 2.0, NAVY)
    c.fill(leaf < 0, LEAF)
    c.fill((leaf < 0) & (c.y > 19.6), LEAF_SHADE)
    # Paper cone, open at the top, flared below the bow
    cone = np.minimum(polygon(c, [(6.6, 20.6), (33.4, 20.6), (22.4, 36.2), (17.6, 36.2)]),
                      polygon(c, [(18.0, 34.6), (22.0, 34.6), (27.4, 42.2), (20, 40.6), (12.6, 42.2)]))
    c.fill(cone < 2.3, NAVY)
    c.fill(cone < 0.3, PAPER)
    c.fill((cone < 0.3) & (c.x > 20 + (36 - c.y) * 0.24), PAPER_SHADE)
    rose(c, 11.6, 15.6, 7.0, PINK, PINK_SHADE, PINK_SHINE)
    rose(c, 28.4, 15.6, 7.0, PINK, PINK_SHADE, PINK_SHINE)
    rose(c, 20, 12.2, 8.2, ROSE, ROSE_SHADE, ROSE_SHINE)
    # Front fold of the paper
    fold = polygon(c, [(6.6, 21.2), (20, 27.0), (33.4, 21.2), (22.4, 36.2), (17.6, 36.2)])
    c.fill(fold < 1.5, NAVY)
    c.fill(fold < 0, PAPER)
    c.fill((fold < 0) & (c.x > 20.4), PAPER_SHADE)
    bow = np.minimum.reduce([oval(c, 15.6, 34.4, 3.7, 2.5, 18), oval(c, 24.4, 34.4, 3.7, 2.5, -18), circle(c, 20, 35, 2.1)])
    c.fill(bow < 1.6, NAVY)
    c.fill(bow < 0, BOW)
    c.fill((bow < 0) & (c.y > 35.4), BOW_SHADE)
    c.fill(np.abs(circle(c, 20, 35, 2.1)) < 0.4, NAVY)
    return c.image()


def draw_roses_petal(scale):
    c = Canvas(14, 14, 1.0, scale)
    petal = melt([oval(c, 7, 7.6, 3.5, 4.7, 24), circle(c, 8.8, 4.4, 1.7)], 1.2)
    c.fill(petal < 1.3, NAVY)
    c.fill(petal < 0, PINK)
    c.fill((petal < 0) & (c.x + c.y * 0.6 > 12.4), PINK_SHADE)
    c.fill(capsule(c, 5.4, 7.6, 6.6, 5.2, 0.6) < 0, PINK_SHINE)
    return c.image()


# ---------------------------------------------------------------- Chai
CUP, CUP_SHADE = (255, 250, 238), (222, 214, 226)
CHAI, CHAI_SHADE, CHAI_FOAM = (206, 128, 62), (166, 92, 42), (240, 186, 122)
BAND, BAND_SHADE = (20, 178, 170), (12, 128, 140)
STEAM = (255, 255, 255)


def cup_shape(c, grow=0.0):
    """Wide at the rim, round at the foot."""
    half = np.interp(c.y, [15, 24, 31, 35.4], [13.4, 12.4, 9.6, 6.6])
    side = (np.abs(c.x - 24) - half) * 0.93
    return np.maximum.reduce([side, 15 - c.y, c.y - 35.4]) - grow


def draw_chai(scale):
    c = Canvas(42, 40, EGG_ZOOM, scale)
    handle = np.abs(oval(c, 10.4, 22.8, 5.6, 5.9)) - 1.7
    rim = egg_shape(c, 24, 15, 14.0, 4.3, 0)
    foot = egg_shape(c, 24, 35.6, 7.4, 1.7, 0)
    body = np.minimum.reduce([cup_shape(c), rim, foot])
    c.fill(np.minimum(handle, body) < 2.2, NAVY)
    c.fill(handle < 0, CUP)
    c.fill((handle < 0) & (c.y > 25.4), CUP_SHADE)
    c.fill((body < 1.1) & (handle < 2.2), NAVY)
    c.fill(body < 0, CUP)
    c.fill((body < 0) & (c.x > 32.6 - np.clip(c.y - 24, 0, 12) * 0.45), CUP_SHADE)
    # Painted band with dots, like truck art
    dip = c.y - 2.4 * (1 - ((c.x - 24) / 12) ** 2)
    band = (cup_shape(c) < 0) & (dip > 27.0) & (dip < 30.2)
    c.fill(band, BAND)
    c.fill(band & (c.x > 30.6), BAND_SHADE)
    for x in (16.0, 19.9, 24.0, 28.1, 32.0):
        y = 28.6 + 2.4 * (1 - ((x - 24) / 12) ** 2)
        c.fill((circle(c, x, y, 1.05) < 0) & band, BOW)
    c.fill(rim < 0.2, NAVY)
    c.fill(rim < -0.1, CUP)
    tea = egg_shape(c, 24, 15.2, 12.0, 2.9, 0)
    c.fill(tea < 0.55, NAVY)
    c.fill(tea < 0, CHAI)
    c.fill((tea < 0) & (oval(c, 24, 16.6, 11.6, 3.0) > 0), CHAI_SHADE)
    c.fill(oval(c, 20.4, 15.8, 4.0, 0.9) < 0, CHAI_FOAM)
    # Happy face
    for side in (-1, 1):
        eye = np.maximum(np.abs(circle(c, 24 + side * 5.0, 24.2, 2.0)) - 0.8, c.y - 24.2)
        c.fill(eye < 0, NAVY)
        c.fill(oval(c, 24 + side * 8.0, 26.2, 1.6, 0.95) < 0, (255, 160, 160))
    mouth = np.maximum(circle(c, 24, 24.8, 2.5), 25.0 - c.y)
    c.fill(mouth < 0.2, NAVY)
    # Steam, so it reads as hot at tray size
    for x, turn in ((18.6, 1), (25.0, -1), (31.0, 1)):
        top, bottom = (1.9, 8.8) if x == 25.0 else (3.4, 9.0)
        line = [[(x + turn * 1.3 * np.sin((y - top) * 0.95), y) for y in np.linspace(top, bottom, 12)]]
        c.fill(strokes(c, line, 0.95) < 1.1, NAVY)
        c.fill(strokes(c, line, 0.95) < 0, STEAM)
    return c.image()


def draw_chai_steam(scale):
    c = Canvas(12, 20, 1.0, scale)
    line = [[(6 + 2.1 * np.sin((y - 3) * 0.48), y) for y in np.linspace(3.4, 16.6, 16)]]
    c.fill(strokes(c, line, 1.25) < 1.25, NAVY)
    c.fill(strokes(c, line, 1.25) < 0, STEAM)
    return c.image()


def draw_chai_clink(scale):
    """Four-pointed sparkles thrown out from where cup and avatar meet."""
    c = Canvas(30, 30, 1.2, scale)
    rays = [capsule(c, 15 + 6.4 * np.cos(a), 15 + 6.4 * np.sin(a), 15 + 9.4 * np.cos(a), 15 + 9.4 * np.sin(a), 0.95, 0.7) for a in np.radians((-60, 0, 60, 120, 180, 240))]
    stars = [polygon(c, star_points(x, y, r, r * 0.3, 4)) for x, y, r in ((15, 15, 6.4), (24.6, 6.4, 3.9), (4.8, 22.8, 3.5), (6.2, 5.8, 2.9), (24.6, 24.4, 3.1))]
    rays, stars = np.minimum.reduce(rays), np.minimum.reduce(stars)
    c.fill(np.minimum(rays, stars) < 1.15, NAVY)
    c.fill(rays < 0, WHITE)
    c.fill(stars < 0, BURST)
    c.fill(polygon(c, star_points(15, 15, 3.4, 1.2, 4)) < 0, WHITE)
    return c.image()


# ---------------------------------------------------------------- Hearts
HEART, HEART_SHADE, HEART_SHINE = (255, 62, 104), (206, 24, 84), (255, 184, 200)


def heart_shape(c, x, y, r):
    t = np.linspace(0, 2 * np.pi, 97)[:-1]
    px = 16 * np.sin(t) ** 3
    py = 13 * np.cos(t) - 5 * np.cos(2 * t) - 2 * np.cos(3 * t) - np.cos(4 * t)
    return polygon(c, [(x + r * u / 16, y - r * v / 16) for u, v in zip(px, py)])


def draw_hearts(scale):
    c = Canvas(40, 38, EGG_ZOOM, scale)
    body = heart_shape(c, 20, 17.6, 14.6) - 1.2
    c.fill(body < 2.4, NAVY)
    c.fill(body < 0, HEART)
    c.fill((body < 0) & (heart_shape(c, 18.4, 15.4, 14.6) - 1.2 > 0), HEART_SHADE)
    c.fill(capsule(c, 8.2, 13.8, 11.6, 9.0, 1.6) < 0, HEART_SHINE)
    c.fill(circle(c, 7.9, 17.6, 1.0) < 0, HEART_SHINE)
    for side in (-1, 1):
        c.fill(oval(c, 20 + side * 5.2, 16.8, 1.9, 2.6) < 0, NAVY)
        c.fill(circle(c, 20 + side * 5.2 - 0.5, 15.8, 0.8) < 0, WHITE)
        c.fill(oval(c, 20 + side * 9.2, 20.4, 1.8, 1.1) < 0, HEART_SHINE)
    mouth = np.maximum(circle(c, 20, 20.0, 3.5), 20.2 - c.y)
    c.fill(mouth < 0, NAVY)
    c.fill((mouth < -0.7) & (circle(c, 20, 23.6, 2.0) < 0), HEART_SHINE)
    return c.image()


def draw_hearts_mini(scale):
    c = Canvas(16, 15, 1.0, scale)
    body = heart_shape(c, 8, 6.9, 5.4) - 0.5
    c.fill(body < 1.4, NAVY)
    c.fill(body < 0, PINK)
    c.fill((body < 0) & (heart_shape(c, 7.2, 5.9, 5.4) - 0.5 > 0), PINK_SHADE)
    c.fill(capsule(c, 4.3, 6.0, 5.4, 4.3, 0.75) < 0, WHITE)
    return c.image()


SPRITES = {
    "egg": draw_egg,
    "egg_splat": draw_splat,
    "egg_drip": draw_drip,
    "egg_yolk": draw_yolk,
    "tomato": draw_tomato,
    "tomato_splat": draw_tomato_splat,
    "tomato_pulp": draw_tomato_pulp,
    "chappal": draw_chappal,
    "chappal_whack": draw_chappal_whack,
    "bomb": draw_bomb,
    "bomb_spark": draw_bomb_spark,
    "bomb_smoke": draw_bomb_smoke,
    "bomb_soot": draw_bomb_soot,
    "bomb_stars": draw_bomb_stars,
    "ice": draw_ice,
    "ice_frost": draw_ice_frost,
    "ice_cracks": draw_ice_cracks,
    "ice_shards": draw_ice_shards,
    "hammer": draw_hammer,
    "hammer_burst": draw_hammer_burst,
    "roses": draw_roses,
    "roses_petal": draw_roses_petal,
    "chai": draw_chai,
    "chai_steam": draw_chai_steam,
    "chai_clink": draw_chai_clink,
    "hearts": draw_hearts,
    "hearts_mini": draw_hearts_mini,
}


def save(job):
    folder, name, scale = job
    path = os.path.join(folder, name + ("" if scale == 1 else f"@{scale}x") + ".png")
    SPRITES[name](scale).save(path, optimize=True)
    return f"{path} {os.path.getsize(path)} bytes"


if __name__ == "__main__":
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join("assets", "effects")
    names = sys.argv[2:] or list(SPRITES)
    os.makedirs(out, exist_ok=True)
    with ProcessPoolExecutor(max_workers=3) as pool:
        for line in pool.map(save, [(out, name, scale) for name in names for scale in (1, 2, 3, 4)]):
            print(line)
