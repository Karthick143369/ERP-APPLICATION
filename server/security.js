import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { z } from 'zod'

const derive = promisify(scrypt)
export const email = z.string().trim().toLowerCase().max(254).pipe(z.email())
export const password = z.string().min(8).max(64)
export const name = z.string().trim().min(2).max(80)
export const digest = value => createHash('sha256').update(value).digest('hex')
export const newToken = () => randomBytes(32).toString('hex')

export async function hashPassword(value) {
  const salt = randomBytes(16).toString('hex')
  const key = await derive(value, salt, 64)
  return salt + ':' + key.toString('hex')
}

export async function verifyPassword(value, hash) {
  const [salt, key] = hash.split(':')
  const attempt = await derive(value, salt, 64)
  return timingSafeEqual(attempt, Buffer.from(key, 'hex'))
}
