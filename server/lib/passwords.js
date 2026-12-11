// Senhas guardadas só como "hash" (mistura sem volta) com sal, usando scrypt (já vem no Node).
import crypto from 'node:crypto';

const N = 16384;
const R = 8;
const P = 1;
const KEYLEN = 32;

export const isHashed = value => typeof value === 'string' && value.startsWith('scrypt$');

export function hashPassword(plain) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(String(plain), salt, KEYLEN, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${key.toString('base64')}`;
}

const DUMMY = hashPassword(crypto.randomUUID());

/** Confere a senha digitada com a guardada (hash; senhas antigas em texto também são aceitas até serem convertidas). */
export function verifyPassword(plain, stored) {
  const input = String(plain ?? '');
  if (!isHashed(stored)) {
    const x = crypto.createHash('sha256').update(input).digest();
    const y = crypto.createHash('sha256').update(String(stored ?? '')).digest();
    return crypto.timingSafeEqual(x, y);
  }
  try {
    const [, n, r, p, salt, key] = stored.split('$');
    const expected = Buffer.from(key, 'base64');
    const actual = crypto.scryptSync(input, Buffer.from(salt, 'base64'), expected.length, { N: Number(n), r: Number(r), p: Number(p) });
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/** Gasta o mesmo tempo de uma conferência real (para não revelar se o usuário existe). */
export const verifyDummy = plain => { verifyPassword(plain, DUMMY); return false; };

export function validateNewPassword(password) {
  const value = String(password ?? '');
  if (value.length < 6) return 'A senha precisa ter pelo menos 6 caracteres.';
  if (value.length > 200) return 'A senha é longa demais.';
  return '';
}
