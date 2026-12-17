const CLOUDINARY_HOST_RE = /(^|\.)res\.cloudinary\.com$/i;
const UPLOAD_MARKER = '/image/upload/';
const SIGNED_SEGMENT_RE = /^s--[^/]+--$/;
const TRANSFORM_KEY_RE = /^(?:[a-z]{1,3}|fl|co|bo|du|dl|pg|fps|sp)_/i;

export interface CloudinaryMediaOptions {
  width?: number;
}

function clampWidth(width?: number): number | null {
  if (typeof width !== 'number' || !Number.isFinite(width) || width <= 0) {
    return null;
  }
  return Math.min(1440, Math.max(64, Math.round(width)));
}

/**
 * Injects Cloudinary automatic format/quality delivery transformations
 * (`f_auto,q_auto` and optional bounded width) for unsigned Cloudinary URLs.
 * Non-Cloudinary URLs, data URIs, signed URLs, and URLs with existing transforms
 * are returned untouched.
 */
export function optimizeCloudinaryUrl(
  uri?: string | null,
  options: CloudinaryMediaOptions = {}
): string {
  if (typeof uri !== 'string') return '';
  const trimmed = uri.trim();
  if (!trimmed || trimmed.startsWith('data:') || !/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return trimmed;
  }

  if (parsed.protocol !== 'https:' || !CLOUDINARY_HOST_RE.test(parsed.hostname)) {
    return trimmed;
  }

  const markerIndex = parsed.pathname.indexOf(UPLOAD_MARKER);
  if (markerIndex === -1) {
    return trimmed;
  }

  const prefix = parsed.pathname.slice(0, markerIndex + UPLOAD_MARKER.length);
  const rest = parsed.pathname.slice(markerIndex + UPLOAD_MARKER.length);
  if (!rest) {
    return trimmed;
  }

  const firstSegment = rest.split('/')[0] || '';
  if (SIGNED_SEGMENT_RE.test(firstSegment)) {
    return trimmed;
  }

  // Leave already-transformed delivery URLs untouched so caller/backend presets are preserved.
  const hasExistingTransform = firstSegment
    .split(',')
    .some((part) => TRANSFORM_KEY_RE.test(part.trim()));
  if (hasExistingTransform) {
    return trimmed;
  }

  const width = clampWidth(options.width);
  const transform = width ? `f_auto,q_auto,c_limit,w_${width}` : 'f_auto,q_auto';
  parsed.pathname = `${prefix}${transform}/${rest}`;
  return parsed.toString();
}
