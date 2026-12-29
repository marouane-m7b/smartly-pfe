import type { NextRequest } from 'next/server'
import { isSameOrigin, redirectAfterPost } from '../../../lib/auth-response'
import { signOut } from '../../../lib/session'

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return new Response(null, { status: 403 })

  await signOut()
  return redirectAfterPost('/connexion')
}
