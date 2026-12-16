#!/usr/bin/env python3
"""
Generate desktop application icons for HTNproX X32 Console:
  - build/icon.png  (1024x1024 RGBA PNG)
  - build/icon.ico  (Windows 7/8/10/11 multi-size ICO: 16..256px)
  - build/icon.icns (macOS Retina ICNS: 128, 256, 512, 1024px)
"""
import math
import os
import struct
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BUILD_DIR = os.path.join(ROOT, "build")
os.makedirs(BUILD_DIR, exist_ok=True)


def clamp(v, lo=0, hi=255):
    return lo if v < lo else (hi if v > hi else int(v))


def encode_png(width, height, rgba_bytes):
    def chunk(tag, data):
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    raw_rows = bytearray()
    stride = width * 4
    for y in range(height):
        raw_rows.append(0)  # filter type 0
        raw_rows.extend(rgba_bytes[y * stride : (y + 1) * stride])

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw_rows), 9)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")


def downsample_box(src_w, src_h, src_rgba, dst_w, dst_h):
    out = bytearray(dst_w * dst_h * 4)
    scale_x = src_w / dst_w
    scale_y = src_h / dst_h
    for dy in range(dst_h):
        sy0 = int(dy * scale_y)
        sy1 = max(sy0 + 1, min(src_h, int((dy + 1) * scale_y)))
        for dx in range(dst_w):
            sx0 = int(dx * scale_x)
            sx1 = max(sx0 + 1, min(src_w, int((dx + 1) * scale_x)))
            r = g = b = a = count = 0
            for sy in range(sy0, sy1):
                row_off = sy * src_w * 4
                for sx in range(sx0, sx1):
                    idx = row_off + sx * 4
                    r += src_rgba[idx]
                    g += src_rgba[idx + 1]
                    b += src_rgba[idx + 2]
                    a += src_rgba[idx + 3]
                    count += 1
            oidx = (dy * dst_w + dx) * 4
            out[oidx] = r // count
            out[oidx + 1] = g // count
            out[oidx + 2] = b // count
            out[oidx + 3] = a // count
    return bytes(out)


def fill_rect(buf, w, h, x0, y0, x1, y1, color):
    x0 = max(0, int(x0))
    y0 = max(0, int(y0))
    x1 = min(w, int(x1))
    y1 = min(h, int(y1))
    if x1 <= x0 or y1 <= y0:
        return
    r, g, b, a = color
    px = bytes((r, g, b, a)) * (x1 - x0)
    for y in range(y0, y1):
        off = (y * w + x0) * 4
        buf[off : off + len(px)] = px


def fill_round_rect(buf, w, h, x0, y0, x1, y1, radius, color_fn):
    x0_i, y0_i = max(0, int(x0)), max(0, int(y0))
    x1_i, y1_i = min(w, int(x1)), min(h, int(y1))
    r2 = radius * radius
    for y in range(y0_i, y1_i):
        for x in range(x0_i, x1_i):
            cx = x0 + radius if x < x0 + radius else (x1 - radius - 1 if x >= x1 - radius else x)
            cy = y0 + radius if y < y0 + radius else (y1 - radius - 1 if y >= y1 - radius else y)
            dx = x - cx
            dy = y - cy
            dist = math.hypot(dx, dy)
            if dist <= radius + 1.0:
                aa = 1.0 if dist <= radius - 0.5 else max(0.0, min(1.0, radius + 0.5 - dist))
                cr, cg, cb, ca = color_fn(x, y, dist)
                off = (y * w + x) * 4
                if aa >= 0.999 and ca == 255:
                    buf[off : off + 4] = bytes((cr, cg, cb, 255))
                else:
                    alpha = (ca / 255.0) * aa
                    inv = 1.0 - alpha
                    buf[off] = clamp(cr * alpha + buf[off] * inv)
                    buf[off + 1] = clamp(cg * alpha + buf[off + 1] * inv)
                    buf[off + 2] = clamp(cb * alpha + buf[off + 2] * inv)
                    buf[off + 3] = clamp(max(buf[off + 3], int(alpha * 255)))


def draw_master_icon(size=512):
    buf = bytearray(size * size * 4)
    pad = int(size * 0.045)
    rad = int(size * 0.21)

    # Outer dark metallic chassis squircle with subtle top sheen & cyan/amber accent edge
    def chassis_color(x, y, dist):
        t = (y - pad) / max(1, (size - 2 * pad))
        edge = dist >= rad - 4
        if edge:
            # Subtle brushed bezel rim
            return (clamp(56 - t * 20), clamp(72 - t * 18), clamp(96 - t * 15), 255)
        r = clamp(18 - t * 10)
        g = clamp(24 - t * 12)
        b = clamp(36 - t * 14)
        return (r, g, b, 255)

    fill_round_rect(buf, size, size, pad, pad, size - pad, size - pad, rad, chassis_color)

    # Inner recessed console panel
    in_pad = int(size * 0.09)
    in_rad = int(size * 0.14)
    fill_round_rect(
        buf,
        size,
        size,
        in_pad,
        in_pad,
        size - in_pad,
        size - in_pad,
        in_rad,
        lambda x, y, d: (9, 13, 22, 255),
    )

    # Top glowing amber & cyan console header bar
    bar_y0 = int(size * 0.15)
    bar_y1 = int(size * 0.215)
    bar_x0 = int(size * 0.16)
    bar_x1 = int(size * 0.84)
    fill_round_rect(
        buf,
        size,
        size,
        bar_x0,
        bar_y0,
        bar_x1,
        bar_y1,
        int(size * 0.02),
        lambda x, y, d: (
            (245, 158, 11, 255)
            if x < size * 0.48
            else ((56, 189, 248, 255) if x < size * 0.72 else (34, 197, 94, 255))
        ),
    )

    # 4 Mixer Channels: Fader track + LED Meter + Brushed Aluminum Fader Cap
    channels = [
        (0.24, 0.44, (56, 189, 248)),   # CH1 Cyan
        (0.41, 0.34, (245, 158, 11)),   # CH2 Amber
        (0.59, 0.56, (34, 197, 94)),    # CH3 Green
        (0.76, 0.39, (244, 63, 94)),    # MASTER Red/Rose
    ]

    track_top = int(size * 0.28)
    track_bot = int(size * 0.78)
    track_w = max(4, int(size * 0.026))
    meter_w = max(4, int(size * 0.024))
    cap_w = int(size * 0.105)
    cap_h = int(size * 0.068)

    for cx_rel, cap_rel, accent in channels:
        cx = int(size * cx_rel)
        # Fader slot
        fill_round_rect(
            buf,
            size,
            size,
            cx - track_w // 2,
            track_top,
            cx + track_w // 2,
            track_bot,
            max(2, track_w // 2),
            lambda x, y, d: (3, 5, 9, 255),
        )
        # LED meter column next to track
        mx = cx + track_w + int(size * 0.022)
        seg_count = 8
        seg_gap = int(size * 0.01)
        seg_h = (track_bot - track_top - seg_gap * (seg_count - 1)) // seg_count
        lit_from = int((cap_rel - 0.28) / 0.5 * seg_count)
        for s in range(seg_count):
            sy0 = track_top + s * (seg_h + seg_gap)
            sy1 = sy0 + seg_h
            is_lit = s >= max(1, lit_from)
            if not is_lit:
                col = (24, 32, 48, 255)
            elif s <= 1:
                col = (239, 68, 68, 255)
            elif s <= 3:
                col = (250, 204, 21, 255)
            else:
                col = (34, 197, 94, 255)
            fill_rect(buf, size, size, mx, sy0, mx + meter_w, sy1, col)

        # Fader Cap
        cy = int(size * cap_rel)
        cap_x0 = cx - cap_w // 2
        cap_x1 = cx + cap_w // 2
        cap_y0 = cy - cap_h // 2
        cap_y1 = cy + cap_h // 2

        def cap_fn(x, y, d, y0=cap_y0, y1=cap_y1, ac=accent):
            t = (y - y0) / max(1, (y1 - y0))
            if abs(t - 0.5) < 0.14:
                return (ac[0], ac[1], ac[2], 255)
            v = clamp(220 - t * 110)
            return (v, clamp(v + 6), clamp(v + 14), 255)

        fill_round_rect(buf, size, size, cap_x0, cap_y0, cap_x1, cap_y1, int(size * 0.015), cap_fn)

    # Bottom status bar accent
    fill_round_rect(
        buf,
        size,
        size,
        int(size * 0.18),
        int(size * 0.825),
        int(size * 0.82),
        int(size * 0.87),
        int(size * 0.018),
        lambda x, y, d: (26, 36, 56, 255),
    )
    fill_round_rect(
        buf,
        size,
        size,
        int(size * 0.21),
        int(size * 0.838),
        int(size * 0.45),
        int(size * 0.858),
        int(size * 0.008),
        lambda x, y, d: (245, 158, 11, 255),
    )
    fill_round_rect(
        buf,
        size,
        size,
        int(size * 0.48),
        int(size * 0.838),
        int(size * 0.79),
        int(size * 0.858),
        int(size * 0.008),
        lambda x, y, d: (56, 189, 248, 255),
    )

    return bytes(buf)


def build_ico(sizes_and_pngs):
    # ICONDIR: reserved(2)=0, type(2)=1, count(2)
    count = len(sizes_and_pngs)
    header = struct.pack("<HHH", 0, 1, count)
    entries = bytearray()
    payload = bytearray()
    offset = 6 + count * 16

    for size, png_bytes, rgba_bytes in sizes_and_pngs:
        # Use PNG payload for 256px and 128px, and DIB (BMP without file header) for <= 64px
        # so Windows 7/8/10/11 Explorer & NSIS both render all sizes cleanly.
        if size >= 128:
            img_data = png_bytes
        else:
            # 32-bit BGRA DIB (bottom-up) + 1bpp AND mask
            bih = struct.pack(
                "<IIIHHIIIIII",
                40,          # biSize
                size,        # biWidth
                size * 2,    # biHeight (XOR + AND)
                1,           # biPlanes
                32,          # biBitCount
                0,           # biCompression (BI_RGB)
                size * size * 4,
                0,
                0,
                0,
                0,
            )
            xor_rows = bytearray()
            and_stride = ((size + 31) // 32) * 4
            and_rows = bytearray(and_stride * size)
            for y in range(size - 1, -1, -1):
                for x in range(size):
                    idx = (y * size + x) * 4
                    r, g, b, a = rgba_bytes[idx], rgba_bytes[idx + 1], rgba_bytes[idx + 2], rgba_bytes[idx + 3]
                    xor_rows.extend((b, g, r, a))
            img_data = bih + bytes(xor_rows) + bytes(and_rows)

        w_byte = 0 if size >= 256 else size
        h_byte = 0 if size >= 256 else size
        entries.extend(
            struct.pack(
                "<BBBBHHII",
                w_byte,
                h_byte,
                0,
                0,
                1,
                32,
                len(img_data),
                offset,
            )
        )
        payload.extend(img_data)
        offset += len(img_data)

    return header + bytes(entries) + bytes(payload)


def build_icns(chunks_dict):
    # Magic 'icns' + total length, followed by 4-byte type + 4-byte length + PNG bytes
    body = bytearray()
    for tag, png_bytes in chunks_dict:
        body.extend(tag)
        body.extend(struct.pack(">I", 8 + len(png_bytes)))
        body.extend(png_bytes)
    return b"icns" + struct.pack(">I", 8 + len(body)) + bytes(body)


def main():
    base_size = 512
    master_512 = draw_master_icon(base_size)

    # Upscale 512 -> 1024 smoothly via 2x bilinear for fast crisp 1024 PNG
    rgba_1024 = bytearray(1024 * 1024 * 4)
    for y in range(1024):
        sy = min(base_size - 1, y // 2)
        src_row = sy * base_size * 4
        dst_row = y * 1024 * 4
        for x in range(1024):
            sx = min(base_size - 1, x // 2)
            s = src_row + sx * 4
            d = dst_row + x * 4
            rgba_1024[d : d + 4] = master_512[s : s + 4]

    png_1024 = encode_png(1024, 1024, bytes(rgba_1024))
    png_512 = encode_png(512, 512, master_512)

    icon_png_path = os.path.join(BUILD_DIR, "icon.png")
    with open(icon_png_path, "wb") as f:
        f.write(png_1024)

    ico_sizes = [16, 24, 32, 48, 64, 128, 256]
    ico_items = []
    png_by_size = {512: png_512, 1024: png_1024}
    for s in ico_sizes:
        rgba_s = downsample_box(base_size, base_size, master_512, s, s)
        png_s = encode_png(s, s, rgba_s)
        png_by_size[s] = png_s
        ico_items.append((s, png_s, rgba_s))

    ico_bytes = build_ico(ico_items)
    icon_ico_path = os.path.join(BUILD_DIR, "icon.ico")
    with open(icon_ico_path, "wb") as f:
        f.write(ico_bytes)

    icns_bytes = build_icns(
        [
            (b"ic07", png_by_size[128]),
            (b"ic08", png_by_size[256]),
            (b"ic09", png_by_size[512]),
            (b"ic10", png_by_size[1024]),
        ]
    )
    icon_icns_path = os.path.join(BUILD_DIR, "icon.icns")
    with open(icon_icns_path, "wb") as f:
        f.write(icns_bytes)

    print("Generated:", icon_png_path, len(png_1024), "bytes")
    print("Generated:", icon_ico_path, len(ico_bytes), "bytes")
    print("Generated:", icon_icns_path, len(icns_bytes), "bytes")


if __name__ == "__main__":
    main()
