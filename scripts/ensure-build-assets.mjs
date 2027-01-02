#!/usr/bin/env node
/**
 * Pure Node.js generator that ensures all desktop packaging assets exist in build/:
 *   - build/icon.png  (1024x1024 RGBA PNG)
 *   - build/icon.ico  (Windows 7/8/10/11 multi-size ICO: 16..256px)
 *   - build/icon.icns (macOS Retina ICNS: 128, 256, 512, 1024px)
 *   - build/entitlements.mac.plist
 *
 * Uses only Node.js built-ins (fs, path, zlib) so it runs reliably on Ubuntu,
 * Windows, and macOS CI runners even when build/ is missing from checkout.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import zlib from 'zlib';

const ENTITLEMENTS_PLIST = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>com.apple.security.cs.allow-jit</key>
  <true/>
  <key>com.apple.security.cs.allow-unsigned-executable-memory</key>
  <true/>
  <key>com.apple.security.cs.disable-library-validation</key>
  <true/>
  <key>com.apple.security.device.audio-input</key>
  <true/>
  <key>com.apple.security.device.microphone</key>
  <true/>
  <key>com.apple.security.device.usb</key>
  <true/>
  <key>com.apple.security.network.client</key>
  <true/>
  <key>com.apple.security.network.server</key>
  <true/>
</dict>
</plist>
`;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function clamp(v, lo = 0, hi = 255) {
  return v < lo ? lo : v > hi ? hi : v | 0;
}

function encodePng(width, height, rgba) {
  const chunk = (tagStr, data) => {
    const tag = Buffer.from(tagStr, 'ascii');
    const lenBuf = Buffer.allocUnsafe(4);
    lenBuf.writeUInt32BE(data.length, 0);
    const crcInput = Buffer.concat([tag, data]);
    const crcBuf = Buffer.allocUnsafe(4);
    crcBuf.writeUInt32BE(crc32(crcInput), 0);
    return Buffer.concat([lenBuf, tag, data, crcBuf]);
  };

  const stride = width * 4;
  const rawRows = Buffer.allocUnsafe((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    rawRows[rowStart] = 0; // filter type 0
    rgba.copy(rawRows, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(rawRows, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function downsampleBox(srcW, srcH, srcRgba, dstW, dstH) {
  const out = Buffer.alloc(dstW * dstH * 4);
  const scaleX = srcW / dstW;
  const scaleY = srcH / dstH;
  for (let dy = 0; dy < dstH; dy++) {
    const sy0 = Math.floor(dy * scaleY);
    const sy1 = Math.max(sy0 + 1, Math.min(srcH, Math.floor((dy + 1) * scaleY)));
    for (let dx = 0; dx < dstW; dx++) {
      const sx0 = Math.floor(dx * scaleX);
      const sx1 = Math.max(sx0 + 1, Math.min(srcW, Math.floor((dx + 1) * scaleX)));
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let count = 0;
      for (let sy = sy0; sy < sy1; sy++) {
        const rowOff = sy * srcW * 4;
        for (let sx = sx0; sx < sx1; sx++) {
          const idx = rowOff + sx * 4;
          r += srcRgba[idx];
          g += srcRgba[idx + 1];
          b += srcRgba[idx + 2];
          a += srcRgba[idx + 3];
          count++;
        }
      }
      const oidx = (dy * dstW + dx) * 4;
      out[oidx] = (r / count) | 0;
      out[oidx + 1] = (g / count) | 0;
      out[oidx + 2] = (b / count) | 0;
      out[oidx + 3] = (a / count) | 0;
    }
  }
  return out;
}

function fillRect(buf, w, h, x0, y0, x1, y1, color) {
  const ix0 = Math.max(0, x0 | 0);
  const iy0 = Math.max(0, y0 | 0);
  const ix1 = Math.min(w, x1 | 0);
  const iy1 = Math.min(h, y1 | 0);
  if (ix1 <= ix0 || iy1 <= iy0) return;
  const [r, g, b, a] = color;
  for (let y = iy0; y < iy1; y++) {
    for (let x = ix0; x < ix1; x++) {
      const off = (y * w + x) * 4;
      buf[off] = r;
      buf[off + 1] = g;
      buf[off + 2] = b;
      buf[off + 3] = a;
    }
  }
}

function fillRoundRect(buf, w, h, x0, y0, x1, y1, radius, colorFn) {
  const ix0 = Math.max(0, x0 | 0);
  const iy0 = Math.max(0, y0 | 0);
  const ix1 = Math.min(w, x1 | 0);
  const iy1 = Math.min(h, y1 | 0);
  for (let y = iy0; y < iy1; y++) {
    for (let x = ix0; x < ix1; x++) {
      const cx = x < x0 + radius ? x0 + radius : x >= x1 - radius ? x1 - radius - 1 : x;
      const cy = y < y0 + radius ? y0 + radius : y >= y1 - radius ? y1 - radius - 1 : y;
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy);
      if (dist <= radius + 1.0) {
        const aa = dist <= radius - 0.5 ? 1.0 : Math.max(0.0, Math.min(1.0, radius + 0.5 - dist));
        const [cr, cg, cb, ca] = colorFn(x, y, dist);
        const off = (y * w + x) * 4;
        if (aa >= 0.999 && ca === 255) {
          buf[off] = cr;
          buf[off + 1] = cg;
          buf[off + 2] = cb;
          buf[off + 3] = 255;
        } else {
          const alpha = (ca / 255.0) * aa;
          const inv = 1.0 - alpha;
          buf[off] = clamp(cr * alpha + buf[off] * inv);
          buf[off + 1] = clamp(cg * alpha + buf[off + 1] * inv);
          buf[off + 2] = clamp(cb * alpha + buf[off + 2] * inv);
          buf[off + 3] = clamp(Math.max(buf[off + 3], (alpha * 255) | 0));
        }
      }
    }
  }
}

function drawMasterIcon(size = 512) {
  const buf = Buffer.alloc(size * size * 4);
  const pad = Math.floor(size * 0.045);
  const rad = Math.floor(size * 0.21);

  fillRoundRect(buf, size, size, pad, pad, size - pad, size - pad, rad, (_x, y, dist) => {
    const t = (y - pad) / Math.max(1, size - 2 * pad);
    if (dist >= rad - 4) {
      return [clamp(56 - t * 20), clamp(72 - t * 18), clamp(96 - t * 15), 255];
    }
    return [clamp(18 - t * 10), clamp(24 - t * 12), clamp(36 - t * 14), 255];
  });

  const inPad = Math.floor(size * 0.09);
  const inRad = Math.floor(size * 0.14);
  fillRoundRect(buf, size, size, inPad, inPad, size - inPad, size - inPad, inRad, () => [9, 13, 22, 255]);

  fillRoundRect(
    buf,
    size,
    size,
    Math.floor(size * 0.16),
    Math.floor(size * 0.15),
    Math.floor(size * 0.84),
    Math.floor(size * 0.215),
    Math.floor(size * 0.02),
    (x) => (x < size * 0.48 ? [245, 158, 11, 255] : x < size * 0.72 ? [56, 189, 248, 255] : [34, 197, 94, 255]),
  );

  const channels = [
    [0.24, 0.44, [56, 189, 248]],
    [0.41, 0.34, [245, 158, 11]],
    [0.59, 0.56, [34, 197, 94]],
    [0.76, 0.39, [244, 63, 94]],
  ];

  const trackTop = Math.floor(size * 0.28);
  const trackBot = Math.floor(size * 0.78);
  const trackW = Math.max(4, Math.floor(size * 0.026));
  const meterW = Math.max(4, Math.floor(size * 0.024));
  const capW = Math.floor(size * 0.105);
  const capH = Math.floor(size * 0.068);

  for (const [cxRel, capRel, accent] of channels) {
    const cx = Math.floor(size * cxRel);
    fillRoundRect(
      buf,
      size,
      size,
      cx - (trackW >> 1),
      trackTop,
      cx + (trackW >> 1),
      trackBot,
      Math.max(2, trackW >> 1),
      () => [3, 5, 9, 255],
    );

    const mx = cx + trackW + Math.floor(size * 0.022);
    const segCount = 8;
    const segGap = Math.floor(size * 0.01);
    const segH = Math.floor((trackBot - trackTop - segGap * (segCount - 1)) / segCount);
    const litFrom = Math.floor(((capRel - 0.28) / 0.5) * segCount);
    for (let s = 0; s < segCount; s++) {
      const sy0 = trackTop + s * (segH + segGap);
      const sy1 = sy0 + segH;
      const isLit = s >= Math.max(1, litFrom);
      const col = !isLit
        ? [24, 32, 48, 255]
        : s <= 1
          ? [239, 68, 68, 255]
          : s <= 3
            ? [250, 204, 21, 255]
            : [34, 197, 94, 255];
      fillRect(buf, size, size, mx, sy0, mx + meterW, sy1, col);
    }

    const cy = Math.floor(size * capRel);
    const capX0 = cx - (capW >> 1);
    const capX1 = cx + (capW >> 1);
    const capY0 = cy - (capH >> 1);
    const capY1 = cy + (capH >> 1);
    fillRoundRect(buf, size, size, capX0, capY0, capX1, capY1, Math.floor(size * 0.015), (_x, y) => {
      const t = (y - capY0) / Math.max(1, capY1 - capY0);
      if (Math.abs(t - 0.5) < 0.14) {
        return [accent[0], accent[1], accent[2], 255];
      }
      const v = clamp(220 - t * 110);
      return [v, clamp(v + 6), clamp(v + 14), 255];
    });
  }

  fillRoundRect(
    buf,
    size,
    size,
    Math.floor(size * 0.18),
    Math.floor(size * 0.825),
    Math.floor(size * 0.82),
    Math.floor(size * 0.87),
    Math.floor(size * 0.018),
    () => [26, 36, 56, 255],
  );
  fillRoundRect(
    buf,
    size,
    size,
    Math.floor(size * 0.21),
    Math.floor(size * 0.838),
    Math.floor(size * 0.45),
    Math.floor(size * 0.858),
    Math.floor(size * 0.008),
    () => [245, 158, 11, 255],
  );
  fillRoundRect(
    buf,
    size,
    size,
    Math.floor(size * 0.48),
    Math.floor(size * 0.838),
    Math.floor(size * 0.79),
    Math.floor(size * 0.858),
    Math.floor(size * 0.008),
    () => [56, 189, 248, 255],
  );

  return buf;
}

function buildIco(items) {
  const count = items.length;
  const header = Buffer.allocUnsafe(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(count, 4);

  const entries = [];
  const payloads = [];
  let offset = 6 + count * 16;

  for (const { size, png, rgba } of items) {
    let imgData;
    if (size >= 256) {
      imgData = png;
    } else {
      const bih = Buffer.alloc(40);
      bih.writeUInt32LE(40, 0);
      bih.writeInt32LE(size, 4);
      bih.writeInt32LE(size * 2, 8);
      bih.writeUInt16LE(1, 12);
      bih.writeUInt16LE(32, 14);
      bih.writeUInt32LE(0, 16);
      bih.writeUInt32LE(size * size * 4, 20);

      const xorRows = Buffer.allocUnsafe(size * size * 4);
      let pos = 0;
      for (let y = size - 1; y >= 0; y--) {
        for (let x = 0; x < size; x++) {
          const idx = (y * size + x) * 4;
          xorRows[pos++] = rgba[idx + 2]; // B
          xorRows[pos++] = rgba[idx + 1]; // G
          xorRows[pos++] = rgba[idx];     // R
          xorRows[pos++] = rgba[idx + 3]; // A
        }
      }
      const andStride = Math.floor((size + 31) / 32) * 4;
      const andRows = Buffer.alloc(andStride * size);
      bih.writeUInt32LE(xorRows.length + andRows.length, 20);
      imgData = Buffer.concat([bih, xorRows, andRows]);
    }

    const entry = Buffer.allocUnsafe(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(imgData.length, 8);
    entry.writeUInt32LE(offset, 12);

    entries.push(entry);
    payloads.push(imgData);
    offset += imgData.length;
  }

  return Buffer.concat([header, ...entries, ...payloads]);
}

function buildIcns(chunks) {
  const parts = [];
  let bodyLen = 0;
  for (const [tag, pngBytes] of chunks) {
    const hdr = Buffer.allocUnsafe(8);
    hdr.write(tag, 0, 4, 'ascii');
    hdr.writeUInt32BE(8 + pngBytes.length, 4);
    parts.push(hdr, pngBytes);
    bodyLen += 8 + pngBytes.length;
  }
  const top = Buffer.allocUnsafe(8);
  top.write('icns', 0, 4, 'ascii');
  top.writeUInt32BE(8 + bodyLen, 4);
  return Buffer.concat([top, ...parts]);
}

const SOURCE_LOGO_REL = path.join('public', 'assets', 'aistudio', 'htnpro_logo_text_cutout_45f3f0f1.png');

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePngRgba(filePath) {
  const data = fs.readFileSync(filePath);
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < 8; i++) {
    if (data[i] !== sig[i]) throw new Error('Invalid PNG signature');
  }
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idatChunks = [];
  while (offset + 8 <= data.length) {
    const length = data.readUInt32BE(offset);
    const type = data.toString('ascii', offset + 4, offset + 8);
    const chunkData = data.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;
    if (type === 'IHDR') {
      width = chunkData.readUInt32BE(0);
      height = chunkData.readUInt32BE(4);
      bitDepth = chunkData[8];
      colorType = chunkData[9];
      interlace = chunkData[12];
    } else if (type === 'IDAT') {
      idatChunks.push(chunkData);
    } else if (type === 'IEND') {
      break;
    }
  }
  if (bitDepth !== 8 || interlace !== 0 || (colorType !== 6 && colorType !== 2)) {
    throw new Error(`Unsupported PNG format (bitDepth=${bitDepth}, colorType=${colorType}, interlace=${interlace})`);
  }
  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const decoded = Buffer.allocUnsafe(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const srcRowStart = y * (stride + 1) + 1;
    const dstRowStart = y * stride;
    for (let x = 0; x < stride; x++) {
      const val = raw[srcRowStart + x];
      const left = x >= bpp ? decoded[dstRowStart + x - bpp] : 0;
      const up = y > 0 ? decoded[dstRowStart - stride + x] : 0;
      const upLeft = y > 0 && x >= bpp ? decoded[dstRowStart - stride + x - bpp] : 0;
      let recon = val;
      if (filter === 1) recon = (val + left) & 0xff;
      else if (filter === 2) recon = (val + up) & 0xff;
      else if (filter === 3) recon = (val + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) recon = (val + paethPredictor(left, up, upLeft)) & 0xff;
      decoded[dstRowStart + x] = recon;
    }
  }
  if (colorType === 6) return { width, height, rgba: decoded };
  const rgba = Buffer.allocUnsafe(width * height * 4);
  for (let i = 0, j = 0; i < decoded.length; i += 3, j += 4) {
    rgba[j] = decoded[i];
    rgba[j + 1] = decoded[i + 1];
    rgba[j + 2] = decoded[i + 2];
    rgba[j + 3] = 255;
  }
  return { width, height, rgba };
}

function downsampleRgbaPremul(srcW, srcH, srcRgba, dstW, dstH) {
  const out = Buffer.allocUnsafe(dstW * dstH * 4);
  const scaleX = srcW / dstW;
  const scaleY = srcH / dstH;
  for (let dy = 0; dy < dstH; dy++) {
    const sy0 = dy * scaleY;
    const sy1 = (dy + 1) * scaleY;
    const iy0 = Math.floor(sy0);
    const iy1 = Math.min(srcH, Math.ceil(sy1));
    for (let dx = 0; dx < dstW; dx++) {
      const sx0 = dx * scaleX;
      const sx1 = (dx + 1) * scaleX;
      const ix0 = Math.floor(sx0);
      const ix1 = Math.min(srcW, Math.ceil(sx1));
      let rp = 0;
      let gp = 0;
      let bp = 0;
      let aSum = 0;
      let wSum = 0;
      for (let sy = iy0; sy < iy1; sy++) {
        const wy = Math.min(sy + 1, sy1) - Math.max(sy, sy0);
        const rowOff = sy * srcW * 4;
        for (let sx = ix0; sx < ix1; sx++) {
          const wx = Math.min(sx + 1, sx1) - Math.max(sx, sx0);
          const w = wx * wy;
          const idx = rowOff + sx * 4;
          const a = srcRgba[idx + 3] / 255;
          const wa = w * a;
          rp += srcRgba[idx] * wa;
          gp += srcRgba[idx + 1] * wa;
          bp += srcRgba[idx + 2] * wa;
          aSum += wa;
          wSum += w;
        }
      }
      const oidx = (dy * dstW + dx) * 4;
      const outA = wSum > 0 ? aSum / wSum : 0;
      if (aSum > 0) {
        out[oidx] = Math.min(255, Math.round(rp / aSum));
        out[oidx + 1] = Math.min(255, Math.round(gp / aSum));
        out[oidx + 2] = Math.min(255, Math.round(bp / aSum));
        out[oidx + 3] = Math.min(255, Math.round(outA * 255));
      } else {
        out[oidx] = 0;
        out[oidx + 1] = 0;
        out[oidx + 2] = 0;
        out[oidx + 3] = 0;
      }
    }
  }
  return out;
}

export function ensureBuildAssets(rootDir = process.cwd(), { force = false } = {}) {
  const buildDir = path.join(rootDir, 'build');
  fs.mkdirSync(buildDir, { recursive: true });

  const iconPngPath = path.join(buildDir, 'icon.png');
  const iconIcoPath = path.join(buildDir, 'icon.ico');
  const iconIcnsPath = path.join(buildDir, 'icon.icns');
  const plistPath = path.join(buildDir, 'entitlements.mac.plist');

  const hasNonEmpty = (p) => fs.existsSync(p) && fs.statSync(p).size > 0;

  if (force || !hasNonEmpty(plistPath)) {
    fs.writeFileSync(plistPath, ENTITLEMENTS_PLIST, 'utf8');
    console.log(`[build-assets] Generated ${path.relative(rootDir, plistPath)}`);
  }

  const sourceLogoPath = path.join(rootDir, SOURCE_LOGO_REL);
  const icnsHasRetinaChunks = (p) => {
    try {
      const buf = fs.readFileSync(p);
      return (
        buf.length > 16 &&
        buf.subarray(0, 4).toString('ascii') === 'icns' &&
        buf.includes(Buffer.from('ic11', 'ascii')) &&
        buf.includes(Buffer.from('ic12', 'ascii')) &&
        buf.includes(Buffer.from('ic13', 'ascii')) &&
        buf.includes(Buffer.from('ic14', 'ascii'))
      );
    } catch {
      return false;
    }
  };
  const isStaleComparedToLogo = (p) => {
    if (!fs.existsSync(sourceLogoPath) || !hasNonEmpty(p)) return false;
    try {
      return fs.statSync(sourceLogoPath).mtimeMs > fs.statSync(p).mtimeMs;
    } catch {
      return false;
    }
  };

  const icoIsWinCompatible = (p) => {
    try {
      const buf = fs.readFileSync(p);
      if (buf.length < 22 || buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) return false;
      const count = buf.readUInt16LE(4);
      if (count < 4 || buf.length < 6 + count * 16) return false;
      for (let i = 0; i < count; i++) {
        const off = 6 + i * 16;
        const w = buf[off] || 256;
        const imgOff = buf.readUInt32LE(off + 12);
        if (imgOff + 4 > buf.length) return false;
        const isPng =
          buf[imgOff] === 0x89 &&
          buf[imgOff + 1] === 0x50 &&
          buf[imgOff + 2] === 0x4e &&
          buf[imgOff + 3] === 0x47;
        // Microsoft ICO spec & NSIS/rcedit prefer DIB/BMP for sizes < 256 and PNG only for 256px
        if (w < 256 && isPng) return false;
      }
      return true;
    } catch {
      return false;
    }
  };

  const needIcons =
    force ||
    !hasNonEmpty(iconPngPath) ||
    !hasNonEmpty(iconIcoPath) ||
    !icoIsWinCompatible(iconIcoPath) ||
    !hasNonEmpty(iconIcnsPath) ||
    !icnsHasRetinaChunks(iconIcnsPath) ||
    isStaleComparedToLogo(iconPngPath) ||
    isStaleComparedToLogo(iconIcoPath) ||
    isStaleComparedToLogo(iconIcnsPath);

  if (needIcons) {
    let srcW = 512;
    let srcH = 512;
    let srcRgba = null;

    if (fs.existsSync(sourceLogoPath)) {
      try {
        const decoded = decodePngRgba(sourceLogoPath);
        srcW = decoded.width;
        srcH = decoded.height;
        srcRgba = decoded.rgba;
        console.log(`[build-assets] Using source logo ${SOURCE_LOGO_REL} (${srcW}x${srcH})`);
      } catch (err) {
        console.warn(`[build-assets] Could not decode ${SOURCE_LOGO_REL}, falling back to generated icon:`, err.message);
      }
    }

    if (!srcRgba) {
      srcRgba = drawMasterIcon(srcW);
    }

    const resize = (s) =>
      srcW === s && srcH === s ? srcRgba : downsampleRgbaPremul(srcW, srcH, srcRgba, s, s);

    const png1024 = encodePng(1024, 1024, resize(1024));
    const png512 = encodePng(512, 512, resize(512));
    if (force || !hasNonEmpty(iconPngPath) || isStaleComparedToLogo(iconPngPath)) {
      fs.writeFileSync(iconPngPath, png1024);
      console.log(`[build-assets] Generated ${path.relative(rootDir, iconPngPath)} (${png1024.length} bytes)`);
    }

    const icoSizes = [16, 24, 32, 48, 64, 128, 256];
    const icoItems = [];
    const pngBySize = { 512: png512, 1024: png1024 };

    for (const s of icoSizes) {
      const rgba = resize(s);
      const png = encodePng(s, s, rgba);
      pngBySize[s] = png;
      icoItems.push({ size: s, png, rgba });
    }

    if (
      force ||
      !hasNonEmpty(iconIcoPath) ||
      !icoIsWinCompatible(iconIcoPath) ||
      isStaleComparedToLogo(iconIcoPath)
    ) {
      const icoBytes = buildIco(icoItems);
      fs.writeFileSync(iconIcoPath, icoBytes);
      console.log(`[build-assets] Generated ${path.relative(rootDir, iconIcoPath)} (${icoBytes.length} bytes)`);
    }

    if (
      force ||
      !hasNonEmpty(iconIcnsPath) ||
      !icnsHasRetinaChunks(iconIcnsPath) ||
      isStaleComparedToLogo(iconIcnsPath)
    ) {
      const icnsBytes = buildIcns([
        ['icp4', pngBySize[16]],
        ['icp5', pngBySize[32]],
        ['icp6', pngBySize[64]],
        ['ic07', pngBySize[128]],
        ['ic08', pngBySize[256]],
        ['ic09', pngBySize[512]],
        ['ic10', pngBySize[1024]],
        ['ic11', pngBySize[32]],
        ['ic12', pngBySize[64]],
        ['ic13', pngBySize[256]],
        ['ic14', pngBySize[512]],
      ]);
      fs.writeFileSync(iconIcnsPath, icnsBytes);
      console.log(`[build-assets] Generated ${path.relative(rootDir, iconIcnsPath)} (${icnsBytes.length} bytes)`);
    }
  }
}

const isCli =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isCli) {
  const force = process.argv.includes('--force');
  ensureBuildAssets(process.cwd(), { force });
}
