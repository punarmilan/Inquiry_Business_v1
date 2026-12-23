const { createHash } = require('node:crypto');
const ApiError = require('../utils/ApiError');
const limits = require('./uiVisual.json');
const { sanitizeSvg, MAX_SVG_BYTES } = require('./uiSvg');

const ALLOWED_MIMES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml'];
const invalid = (msg) => {
  throw new ApiError(422, msg || 'Choose a valid PNG, JPEG, WebP, GIF or safe SVG up to 2 MB and 2048 pixels per side.', 'UI_IMAGE_INVALID');
};

function parseWebp(data) {
  if (data.length < 30 || data.toString('ascii', 0, 4) !== 'RIFF' || data.toString('ascii', 8, 12) !== 'WEBP') invalid('Invalid WebP file signature.');
  const chunk = data.toString('ascii', 12, 16);
  let width = 0, height = 0, hasAlpha = false, animated = false;
  if (chunk === 'VP8X') {
    if (data.length < 30) invalid('Truncated WebP VP8X header.');
    const flags = data[20];
    animated = Boolean(flags & 0x02);
    hasAlpha = Boolean(flags & 0x10);
    width = 1 + data.readUIntLE(24, 3);
    height = 1 + data.readUIntLE(27, 3);
  } else if (chunk === 'VP8L') {
    if (data.length < 25 || data[20] !== 0x2f) invalid('Invalid WebP VP8L header.');
    const bits = data.readUInt32LE(21);
    width = (bits & 0x3fff) + 1;
    height = ((bits >> 14) & 0x3fff) + 1;
    hasAlpha = Boolean((bits >> 28) & 1);
  } else if (chunk === 'VP8 ') {
    if (data.length < 30 || data[23] !== 0x9d || data[24] !== 0x01 || data[25] !== 0x2a) invalid('Invalid WebP VP8 header.');
    width = data.readUInt16LE(26) & 0x3fff;
    height = data.readUInt16LE(28) & 0x3fff;
  } else {
    invalid('Unsupported WebP format.');
  }
  let frameCount = animated ? 0 : 1;
  if (animated) {
    let offset = 12;
    while (offset + 8 <= data.length) {
      const id = data.toString('ascii', offset, offset + 4);
      const size = data.readUInt32LE(offset + 4);
      if (id === 'ANMF') frameCount += 1;
      if (frameCount > 120) invalid('Animated WebP exceeds the 120-frame limit.');
      offset += 8 + size + (size % 2);
    }
    frameCount = Math.max(1, frameCount);
  }
  return { width, height, hasAlpha, animated, frameCount };
}

function parseGif(data) {
  if (data.length < 14) invalid('Invalid GIF header.');
  const sig = data.toString('ascii', 0, 6);
  if (sig !== 'GIF87a' && sig !== 'GIF89a') invalid('Invalid GIF signature.');
  const width = data.readUInt16LE(6);
  const height = data.readUInt16LE(8);
  // Count image descriptor blocks safely (bounded loop, no decompression)
  let frameCount = 0;
  let offset = 13;
  const packed = data[10];
  if (packed & 0x80) offset += 3 * (1 << ((packed & 0x07) + 1));
  while (offset < data.length) {
    const block = data[offset++];
    if (block === 0x3b) break;
    if (block === 0x2c) {
      frameCount += 1;
      if (frameCount > 120) invalid('Animated GIF exceeds the 120-frame limit.');
      if (offset + 9 > data.length) break;
      const localPacked = data[offset + 8];
      offset += 9;
      if (localPacked & 0x80) offset += 3 * (1 << ((localPacked & 0x07) + 1));
      if (offset >= data.length) break;
      offset += 1; // LZW min code size
      while (offset < data.length) {
        const sub = data[offset++];
        if (sub === 0) break;
        offset += sub;
      }
    } else if (block === 0x21) {
      offset += 1; // extension label
      while (offset < data.length) {
        const sub = data[offset++];
        if (sub === 0) break;
        offset += sub;
      }
    } else {
      break;
    }
  }
  frameCount = Math.max(1, frameCount);
  return { width, height, hasAlpha: true, animated: frameCount > 1, frameCount };
}

function validateImage({ mimeType, dataBase64 }) {
  if (!ALLOWED_MIMES.includes(mimeType) || typeof dataBase64 !== 'string'
    || dataBase64.length > Math.ceil(limits.imageMaxBytes / 3) * 4 || dataBase64.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(dataBase64)) invalid();
  const raw = Buffer.from(dataBase64, 'base64');
  if (raw.length < 16 || raw.length > limits.imageMaxBytes || raw.toString('base64') !== dataBase64) invalid();

  if (mimeType === 'image/svg+xml') {
    if (raw.length > MAX_SVG_BYTES) invalid('SVG must be 48 KB or smaller.');
    const doc = sanitizeSvg(raw.toString('utf8'));
    if (!doc) invalid('SVG contains unsupported or unsafe elements. Scripts, external links, images, and event handlers are blocked.');
    const data = Buffer.from(doc.sanitized, 'utf8');
    const width = Math.min(limits.imageMaxDimension, Math.max(1, Math.round(doc.width)));
    const height = Math.min(limits.imageMaxDimension, Math.max(1, Math.round(doc.height)));
    return {
      kind: 'svg', mimeType, data, svgContent: doc.sanitized, size: data.length, width, height,
      fps: 0, duration: 0, hasAlpha: true, animated: false, frameCount: 1,
      sha256: createHash('sha256').update(data).digest('hex'),
    };
  }

  let width = 0, height = 0, hasAlpha = false, animated = false, frameCount = 1;
  if (mimeType === 'image/png') {
    if (raw.length < 24 || raw.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' || raw.toString('ascii', 12, 16) !== 'IHDR'
      || raw.subarray(-8).toString('hex') !== '49454e44ae426082') invalid();
    width = raw.readUInt32BE(16);
    height = raw.readUInt32BE(20);
    const colorType = raw[25];
    hasAlpha = colorType === 4 || colorType === 6 || raw.includes(Buffer.from('tRNS'));
  } else if (mimeType === 'image/jpeg') {
    if (raw.length < 24 || raw[0] !== 0xff || raw[1] !== 0xd8 || raw.at(-2) !== 0xff || raw.at(-1) !== 0xd9) invalid();
    let offset = 2;
    while (offset + 4 < raw.length) {
      if (raw[offset++] !== 0xff) invalid();
      while (raw[offset] === 0xff) offset++;
      const marker = raw[offset++];
      if (marker === 0xda || marker === 0xd9) break;
      const length = raw.readUInt16BE(offset);
      if (length < 2 || offset + length > raw.length) invalid();
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
        if (length < 8) invalid();
        height = raw.readUInt16BE(offset + 3);
        width = raw.readUInt16BE(offset + 5);
        break;
      }
      offset += length;
    }
  } else if (mimeType === 'image/webp') {
    ({ width, height, hasAlpha, animated, frameCount } = parseWebp(raw));
  } else if (mimeType === 'image/gif') {
    ({ width, height, hasAlpha, animated, frameCount } = parseGif(raw));
  }

  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > limits.imageMaxDimension || height > limits.imageMaxDimension) invalid();
  return {
    kind: 'image', mimeType, data: raw, size: raw.length, width, height,
    fps: 0, duration: 0, hasAlpha, animated, frameCount,
    sha256: createHash('sha256').update(raw).digest('hex'),
  };
}

module.exports = { validateImage, ALLOWED_MIMES };
