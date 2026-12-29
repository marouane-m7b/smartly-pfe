import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const deriveKey = promisify(scrypt)
const options = { N: 2 ** 17, r: 8, p: 1, maxmem: 192 * 1024 * 1024 }
const keyLength = 32
const fallbackSalt = Buffer.alloc(16)

export async function hashPassword(password) {
  const salt = randomBytes(16)
  const key = await deriveKey(password, salt, keyLength, options)
  return `${salt.toString('hex')}:${key.toString('hex')}`
}

export async function verifyPassword(password, stored) {
  const [saltHex, keyHex] = stored?.split(':') ?? []
  const valid = /^[a-f0-9]{32}$/.test(saltHex ?? '') && /^[a-f0-9]{64}$/.test(keyHex ?? '')
  const salt = valid ? Buffer.from(saltHex, 'hex') : fallbackSalt
  const expected = valid ? Buffer.from(keyHex, 'hex') : Buffer.alloc(keyLength)
  const actual = await deriveKey(password, salt, keyLength, options)
  return timingSafeEqual(actual, expected) && valid
}
