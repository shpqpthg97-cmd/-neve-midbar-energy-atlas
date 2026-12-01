// Two-step sign-in for the administrator: time-based one-time codes (RFC 6238,
// the format used by Google/Microsoft Authenticator). The shared secret is stored
// encrypted (AES-GCM, key derived from ATLAS_SESSION_KEY) and never sent back
// after enrollment.
import QR from 'qrcode/lib/core/qrcode.js';

const encoder = new TextEncoder(), STEP = 30, DIGITS = 6;
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const ISSUER = 'Neve Midbar Atlas';

export function base32(bytes) {
  let bits = 0, value = 0, out = '';
  for (const b of bytes) { value = (value << 8) | b; bits += 8; while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
export function unbase32(text) {
  const clean = String(text).toUpperCase().replace(/[\s=-]/g, ''), out = [];
  let bits = 0, value = 0;
  for (const c of clean) { const i = B32.indexOf(c); if (i < 0) throw Error('base32'); value = (value << 5) | i; bits += 5; if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; } }
  return new Uint8Array(out);
}
export const newSecret = () => base32(crypto.getRandomValues(new Uint8Array(20)));

export async function totp(secret, step) {
  const key = await crypto.subtle.importKey('raw', unbase32(secret), {name: 'HMAC', hash: 'SHA-1'}, false, ['sign']);
  const counter = new Uint8Array(8); let n = step;
  for (let i = 7; i >= 0; i--) { counter[i] = n & 255; n = Math.floor(n / 256); }
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, counter)), o = h[19] & 15;
  const code = ((h[o] & 127) << 24 | h[o + 1] << 16 | h[o + 2] << 8 | h[o + 3]) % 10 ** DIGITS;
  return String(code).padStart(DIGITS, '0');
}
export const currentStep = (now = Date.now()) => Math.floor(now / 1000 / STEP);

// Accepts the current code and one step either side (clock drift). Returns the
// matched step so the caller can refuse a code that was already used.
export async function verify(secret, code, lastStep = 0, now = Date.now()) {
  if (!/^\d{6}$/.test(String(code || ''))) return 0;
  const step = currentStep(now);
  for (const s of [step, step - 1, step + 1]) {
    if (s > lastStep && await totp(secret, s) === code) return s;
  }
  return 0;
}

async function aesKey(env) {
  const raw = await crypto.subtle.importKey('raw', encoder.encode(env.ATLAS_SESSION_KEY), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
  const bits = await crypto.subtle.sign('HMAC', raw, encoder.encode('atlas-totp-secret-v1'));
  return crypto.subtle.importKey('raw', bits, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
const b64 = bytes => btoa(String.fromCharCode(...bytes));
const unb64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));
export async function seal(secret, env) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({name: 'AES-GCM', iv}, await aesKey(env), encoder.encode(secret)));
  return 'v1.' + b64(iv) + '.' + b64(data);
}
export async function open(sealed, env) {
  const [v, iv, data] = String(sealed || '').split('.');
  if (v !== 'v1' || !iv || !data) return '';
  try { return new TextDecoder().decode(await crypto.subtle.decrypt({name: 'AES-GCM', iv: unb64(iv)}, await aesKey(env), unb64(data))); }
  catch { return ''; }
}

export function otpauthUri(secret, email) {
  const label = encodeURIComponent(ISSUER + ':' + email);
  return 'otpauth://totp/' + label + '?secret=' + secret + '&issuer=' + encodeURIComponent(ISSUER) + '&algorithm=SHA1&digits=' + DIGITS + '&period=' + STEP;
}

// QR code as an SVG data URI (the sign-in page allows only data: images).
export function qrDataUri(text) {
  const {modules} = QR.create(text, {errorCorrectionLevel: 'M'}), size = modules.size, q = 4, total = size + q * 2;
  let path = '';
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (modules.get(y, x)) path += 'M' + (x + q) + ' ' + (y + q) + 'h1v1h-1z';
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + total + ' ' + total + '" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="' + path + '" fill="#000"/></svg>';
  return 'data:image/svg+xml;base64,' + btoa(svg);
}
