#!/usr/bin/env python3
"""Builds the Library tab icon: a crescent moon with two "z"s, as a 36 frame
sprite in the same format as Zen's own Library icons (28px frames, 128 unit
viewBox, context-fill for the body and context-stroke for the outline).

Frame 0 is the resting icon. Clicking the tab plays all 36 frames once: the
"z"s float up and to the right and fade, while new ones rise out of the moon
into their place. The last frame equals the first.

"""

import math
import os

FRAMES = 36
SIZE = 28
OUT = os.path.join(os.path.dirname(__file__), "..", "src", "resources", "zen-tab-snooze")

# Crescent: big circle minus a smaller one offset to the top right.
C1 = (56.0, 74.0, 40.0)
C2 = (82.0, 52.0, 31.0)


def circle_intersections(a, b):
    (x0, y0, r0), (x1, y1, r1) = a, b
    dx, dy = x1 - x0, y1 - y0
    d = math.hypot(dx, dy)
    along = (r0 * r0 - r1 * r1 + d * d) / (2 * d)
    h = math.sqrt(r0 * r0 - along * along)
    mx, my = x0 + along * dx / d, y0 + along * dy / d
    return (mx + h * dy / d, my - h * dx / d), (mx - h * dy / d, my + h * dx / d)


def crescent_path():
    p1, p2 = circle_intersections(C1, C2)
    r1, r2 = C1[2], C2[2]
    # Long way round the big circle, then back along the inner edge of the cut.
    return (
        f"M{p1[0]:.2f} {p1[1]:.2f}"
        f"A{r1} {r1} 0 1 0 {p2[0]:.2f} {p2[1]:.2f}"
        f"A{r2} {r2} 0 0 1 {p1[0]:.2f} {p1[1]:.2f}Z"
    )


def z_path(x, y, s):
    return f"M{x:.2f} {y:.2f}h{s:.2f}l{-s:.2f} {s:.2f}h{s:.2f}"


def ease(t):
    return 0.5 - 0.5 * math.cos(math.pi * max(0.0, min(1.0, t)))


MOON = crescent_path()
# Where each "z" rests, its size, and when it starts moving.
ZS = ((78, 24, 19, 0.0), (101, 11, 11, 0.12))
# How far a "z" travels up and to the right before it is gone.
DRIFT = (16, -16)


def z_copy(x, y, s, k, fading_in):
    """One "z" on its way: k = 0 at the start of the trip, 1 at the end."""
    if fading_in:
        # Rises out of the moon, from down left, growing into its resting spot.
        dx, dy = -DRIFT[0] * (1 - k), -DRIFT[1] * (1 - k)
        scale, opacity = 0.55 + 0.45 * k, k
    else:
        # Floats away up and to the right, shrinking a little as it fades.
        dx, dy = DRIFT[0] * k, DRIFT[1] * k
        scale, opacity = 1 - 0.3 * k, 1 - k
    if opacity <= 0.001:
        return ""
    cx, cy = x + s / 2, y + s / 2
    return (
        f'<path stroke="context-stroke" stroke-linecap="round" stroke-linejoin="round" '
        f'stroke-width="7.1" d="{z_path(x, y, s)}" opacity="{opacity:.3f}" '
        f'transform="translate({cx + dx:.2f} {cy + dy:.2f}) scale({scale:.3f}) '
        f'translate({-cx:.2f} {-cy:.2f})"/>'
    )


def frame(i):
    t = i / (FRAMES - 1)
    zs = []
    for x, y, s, delay in ZS:
        k = ease((t - delay) / (1 - delay))
        if i in (0, FRAMES - 1):
            zs.append(z_copy(x, y, s, 0, False))
            continue
        # The old "z" drifts off while the next one rises into its place.
        zs.append(z_copy(x, y, s, k, False))
        zs.append(z_copy(x, y, s, k, True))

    moon = (
        f'<path fill="context-fill" d="{MOON}"/>'
        f'<path fill="context-fill" d="{MOON}" style="mix-blend-mode:overlay;opacity:.1"/>'
        f'<path stroke="context-stroke" stroke-width="7.1" stroke-linejoin="round" d="{MOON}"/>'
    )
    x = f' x="{i * SIZE}"' if i else ""
    return f'<svg width="{SIZE}" height="{SIZE}"{x} viewBox="0 0 128 128">{moon}{"".join(zs)}</svg>'


def main():
    os.makedirs(OUT, exist_ok=True)
    sprite = (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{SIZE * FRAMES}" height="{SIZE}" '
        'fill="none">' + "".join(frame(i) for i in range(FRAMES)) + "</svg>\n"
    )
    with open(os.path.join(OUT, "snooze-sprite.svg"), "w") as f:
        f.write(sprite)


if __name__ == "__main__":
    main()
