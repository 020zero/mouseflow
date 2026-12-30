"""Generate MouseFlow toolbar/store icons (monochrome mouse glyph) without
third-party libraries. Usage: python tools/make_icons.py"""
import math, os, struct, zlib

OUT = os.path.join(os.path.dirname(__file__), '..', 'icons')

def png(path, w, h, px):
    raw = b''.join(b'\x00' + bytes(px[y*w*4:(y+1)*w*4]) for y in range(h))
    def chunk(t, d):
        c = struct.pack('>I', len(d)) + t + d
        return c + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    data = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) \
        + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')
    open(path, 'wb').write(data)

def sd_round_rect(x, y, cx, cy, hw, hh, r):
    qx, qy = abs(x - cx) - hw + r, abs(y - cy) - hh + r
    return math.hypot(max(qx, 0), max(qy, 0)) + min(max(qx, qy), 0) - r

def sd_segment(x, y, ax, ay, bx, by):
    px, py, vx, vy = x - ax, y - ay, bx - ax, by - ay
    t = max(0, min(1, (px*vx + py*vy) / (vx*vx + vy*vy)))
    return math.hypot(px - vx*t, py - vy*t)

def render(size):
    s = size / 128.0
    stroke = max(1.2, 8 * s) if size > 16 else 1.5
    ss = 4  # supersampling
    px = bytearray(size * size * 4)
    for j in range(size):
        for i in range(size):
            cov = 0
            for sy in range(ss):
                for sx in range(ss):
                    x = (i + (sx + .5) / ss) / s
                    y = (j + (sy + .5) / ss) / s
                    w = stroke / s
                    body = abs(sd_round_rect(x, y, 64, 66, 34, 52, 34)) - w / 2
                    split = sd_segment(x, y, 64, 14, 64, 52) - w / 2
                    seam = sd_segment(x, y, 30, 52, 98, 52) - w / 2
                    wheel = sd_round_rect(x, y, 64, 36, 5, 11, 5)
                    d = min(body, split, seam)
                    inside = d <= 0 or wheel <= 0
                    cov += 1 if inside else 0
            a = cov / (ss * ss)
            k = (j * size + i) * 4
            px[k:k+4] = bytes((32, 33, 36, int(round(a * 255))))
    return px

os.makedirs(OUT, exist_ok=True)
for n in (16, 32, 48, 128):
    png(os.path.join(OUT, f'icon{n}.png'), n, n, render(n))
print('ok')
