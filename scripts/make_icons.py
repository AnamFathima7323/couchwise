"""Draws the extension icons (red rounded square with a white star) without any image library.

Usage: python3 scripts/make_icons.py
"""
import math
import pathlib
import struct
import zlib

OUT = pathlib.Path(__file__).resolve().parent.parent / "extension" / "icons"
VIOLET = (124, 92, 255)
WHITE = (255, 255, 255)


def png(size, pixels):
    raw = b"".join(b"\x00" + bytes(c for px in row for c in px) for row in pixels)

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")


def star(cx, cy, r_out, r_in):
    pts = []
    for i in range(10):
        r = r_out if i % 2 == 0 else r_in
        a = -math.pi / 2 + i * math.pi / 5
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def inside(poly, x, y):
    hit = False
    j = len(poly) - 1
    for i in range(len(poly)):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            hit = not hit
        j = i
    return hit


def draw(size):
    ss = 4  # supersampling for smooth edges
    radius = size * 0.22
    poly = star(size / 2, size * 0.53, size * 0.36, size * 0.15)
    rows = []
    for y in range(size):
        row = []
        for x in range(size):
            bg = fg = 0
            for sy in range(ss):
                for sx in range(ss):
                    px, py = x + (sx + 0.5) / ss, y + (sy + 0.5) / ss
                    dx = max(radius - px, 0, px - (size - radius))
                    dy = max(radius - py, 0, py - (size - radius))
                    if dx * dx + dy * dy <= radius * radius:
                        bg += 1
                        if inside(poly, px, py):
                            fg += 1
            n = ss * ss
            if bg == 0:
                row.append((0, 0, 0, 0))
                continue
            t = fg / bg
            col = tuple(round(VIOLET[i] * (1 - t) + WHITE[i] * t) for i in range(3))
            row.append(col + (round(255 * bg / n),))
        rows.append(row)
    return rows


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for s in (16, 32, 48, 128):
        (OUT / f"icon-{s}.png").write_bytes(png(s, draw(s)))
        print("wrote", OUT / f"icon-{s}.png")
