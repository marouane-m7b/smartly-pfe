import 'server-only'
import { createHash, randomBytes } from 'node:crypto'
import { cookies } from 'next/headers'
import { getDb } from './db'
import { verifyPassword } from './passwords.mjs'

export type Role = 'dirigeant' | 'salarie' | 'comptable'

type Membership = {
  organizationId: string
  role: Role
}

type User = {
  _id: string
  passwordHash: string
  memberships: Membership[]
}

type Session = {
  _id: string
  userId: string
  organizationId: string
  expiresAt: Date
}

const cookieName = 'smartly_session'
const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  path: '/',
}
const sessionDurationMs = 8 * 60 * 60 * 1000

function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

export async function signIn(email: string, password: string) {
  const db = getDb()
  const user = await db.collection<User>('users').findOne({ _id: email })
  const validPassword = await verifyPassword(password, user?.passwordHash)
  if (!validPassword || !user?.memberships.length) return false

  const token = randomBytes(32).toString('hex')
  const expiresAt = new Date(Date.now() + sessionDurationMs)
  await db.collection<Session>('sessions').insertOne({
    _id: hashToken(token),
    userId: user._id,
    organizationId: user.memberships[0].organizationId,
    expiresAt,
  })
  const cookieStore = await cookies()
  cookieStore.set(cookieName, token, { ...cookieOptions, expires: expiresAt })
  return true
}

export async function getSession() {
  const token = (await cookies()).get(cookieName)?.value
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null

  const db = getDb()
  const session = await db.collection<Session>('sessions').findOne({
    _id: hashToken(token),
    expiresAt: { $gt: new Date() },
  })
  if (!session) return null

  const user = await db.collection<User>('users').findOne(
    { _id: session.userId },
    { projection: { memberships: 1 } },
  )
  const membership = user?.memberships.find(({ organizationId }) => organizationId === session.organizationId)
  if (!membership) return null

  return { id: session._id, userId: session.userId, membership, memberships: user.memberships }
}

export async function listMemberOrganizations(memberships: Membership[]) {
  return getDb().collection<{ _id: string; name: string }>('organizations')
    .find({ _id: { $in: memberships.map(({ organizationId }) => organizationId) } })
    .sort({ name: 1 })
    .toArray()
}

export async function selectOrganization(organizationId: string) {
  const session = await getSession()
  if (!session?.memberships.some((membership) => membership.organizationId === organizationId)) return false

  const result = await getDb().collection<Session>('sessions').updateOne(
    { _id: session.id, expiresAt: { $gt: new Date() } },
    { $set: { organizationId } },
  )
  return result.matchedCount === 1
}

export async function signOut() {
  const cookieStore = await cookies()
  const token = cookieStore.get(cookieName)?.value
  if (token && /^[a-f0-9]{64}$/.test(token)) {
    await getDb().collection<Session>('sessions').deleteOne({ _id: hashToken(token) })
  }
  cookieStore.set(cookieName, '', { ...cookieOptions, maxAge: 0 })
}
