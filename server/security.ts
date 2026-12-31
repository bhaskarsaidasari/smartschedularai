import crypto from 'node:crypto';
import { argon2id, argon2Verify } from 'hash-wasm';
import type { Request, Response } from 'express';

const ARGON2_MEMORY_KB = 19456;
const ARGON2_ITERATIONS = 2;
const ARGON2_PARALLELISM = 1;
const ARGON2_HASH_LENGTH = 32;

const SESSION_COOKIE_NAME = 'smartsched_session';
const SESSION_TTL_SECONDS = 60 * 60 * 8; // 8 hours

// Unambiguous uppercase alphanumeric alphabet (excludes 0, O, 1, I, L)
const KEY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export async function hashSecretArgon2id(plain: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  return argon2id({
    password: plain,
    salt: new Uint8Array(salt),
    parallelism: ARGON2_PARALLELISM,
    iterations: ARGON2_ITERATIONS,
    memorySize: ARGON2_MEMORY_KB,
    hashLength: ARGON2_HASH_LENGTH,
    outputType: 'encoded',
  });
}

export async function verifySecretArgon2id(plain: string, encodedHash: string): Promise<boolean> {
  if (!plain || !encodedHash || !encodedHash.startsWith('$argon2id$')) {
    return false;
  }
  try {
    return await argon2Verify({ password: plain, hash: encodedHash });
  } catch {
    return false;
  }
}

export function generateFacultyAccessKey(): string {
  // 20 unbiased random characters formatted as SSK-XXXX-XXXX-XXXX-XXXX-XXXX (~100 bits entropy)
  const chars: string[] = [];
  const limit = Math.floor(256 / KEY_ALPHABET.length) * KEY_ALPHABET.length;
  while (chars.length < 20) {
    const bytes = crypto.randomBytes(32);
    for (let i = 0; i < bytes.length && chars.length < 20; i += 1) {
      const val = bytes[i];
      if (val < limit) {
        chars.push(KEY_ALPHABET[val % KEY_ALPHABET.length]);
      }
    }
  }
  const groups = [
    chars.slice(0, 4).join(''),
    chars.slice(4, 8).join(''),
    chars.slice(8, 12).join(''),
    chars.slice(12, 16).join(''),
    chars.slice(16, 20).join(''),
  ];
  return `SSK-${groups.join('-')}`;
}

export function generateOpaqueToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function validatePasswordStrength(password: string): string | null {
  if (password.length < 10) {
    return 'Password must be at least 10 characters long.';
  }
  if (!/[A-Z]/.test(password)) {
    return 'Password must include at least one uppercase letter.';
  }
  if (!/[a-z]/.test(password)) {
    return 'Password must include at least one lowercase letter.';
  }
  if (!/[0-9]/.test(password)) {
    return 'Password must include at least one number.';
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return 'Password must include at least one special character.';
  }
  return null;
}

export function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const out: Record<string, string> = {};
  if (!header) {
    return out;
  }
  const parts = header.split(';');
  for (const part of parts) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }
    const key = part.slice(0, eqIndex).trim();
    const rawVal = part.slice(eqIndex + 1).trim();
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

export function getSessionCookieToken(req: Request): string | null {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE_NAME];
  return typeof token === 'string' && token.length >= 20 ? token : null;
}

export function setSessionCookie(res: Response, rawToken: string): void {
  const cookie = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    'Secure',
    'SameSite=None',
    'Partitioned',
    `Max-Age=${SESSION_TTL_SECONDS}`,
  ].join('; ');
  res.setHeader('Set-Cookie', cookie);
}

export function clearSessionCookie(res: Response): void {
  const cookie = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Secure',
    'SameSite=None',
    'Partitioned',
    'Max-Age=0',
  ].join('; ');
  res.setHeader('Set-Cookie', cookie);
}

export function getSessionExpiryIso(): string {
  return new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim().slice(0, 64);
  }
  return (req.socket?.remoteAddress || 'unknown').slice(0, 64);
}

export function verifyOriginOrCustomHeader(req: Request): boolean {
  const requestedWith = req.headers['x-requested-with'];
  if (requestedWith === 'SmartSchedAI') {
    return true;
  }
  const origin = req.headers.origin;
  const hostHeader = req.headers['x-forwarded-host'] || req.headers.host;
  if (typeof origin === 'string' && typeof hostHeader === 'string') {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      const expectedHost = hostHeader.split(',')[0].trim().toLowerCase();
      return originHost === expectedHost;
    } catch {
      return false;
    }
  }
  return false;
}

// Sliding-window rate limiter for authentication routes
interface RateEntry {
  timestamps: number[];
}

const rateBuckets = new Map<string, RateEntry>();

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

export function checkRateLimit(
  bucketKey: string,
  maxAttempts: number,
  windowMs: number,
): RateLimitResult {
  const now = Date.now();
  const entry = rateBuckets.get(bucketKey) || { timestamps: [] };
  const fresh = entry.timestamps.filter((t) => now - t < windowMs);
  if (fresh.length >= maxAttempts) {
    const oldest = fresh[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    rateBuckets.set(bucketKey, { timestamps: fresh });
    return { allowed: false, retryAfterSeconds };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

export function recordRateLimitFailure(bucketKey: string, windowMs: number): void {
  const now = Date.now();
  const entry = rateBuckets.get(bucketKey) || { timestamps: [] };
  const fresh = entry.timestamps.filter((t) => now - t < windowMs);
  fresh.push(now);
  rateBuckets.set(bucketKey, { timestamps: fresh });
}

export function clearRateLimit(bucketKey: string): void {
  rateBuckets.delete(bucketKey);
}

// Prune stale buckets periodically so memory stays bounded
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of rateBuckets.entries()) {
    const fresh = entry.timestamps.filter((t) => now - t < 15 * 60 * 1000);
    if (fresh.length === 0) {
      rateBuckets.delete(key);
    } else {
      rateBuckets.set(key, { timestamps: fresh });
    }
  }
}, 5 * 60 * 1000).unref();
