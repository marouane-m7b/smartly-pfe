import type { NextRequest } from 'next/server'
import { isSameOrigin, redirectAfterPost } from '../../../lib/auth-response'
import { signIn } from '../../../lib/session'

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return new Response(null, { status: 403 })

  const form = await request.formData().catch(() => null)
  const email = form?.get('email')
  const password = form?.get('password')
  if (typeof email !== 'string' || typeof password !== 'string'
      || email.length > 254 || password.length === 0 || password.length > 256) {
    return redirectAfterPost('/connexion?erreur=identifiants')
  }

  const signedIn = await signIn(email.trim().toLowerCase(), password)
  return redirectAfterPost(signedIn ? '/contacts' : '/connexion?erreur=identifiants')
}
