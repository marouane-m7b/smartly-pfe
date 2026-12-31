import type { NextRequest } from 'next/server'
import { isSameOrigin, redirectAfterPost } from '../../../lib/auth-response'
import { selectOrganization } from '../../../lib/session'

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return new Response(null, { status: 403 })

  const form = await request.formData().catch(() => null)
  const organizationId = form?.get('organizationId')
  if (typeof organizationId !== 'string') return new Response(null, { status: 400 })
  if (!(await selectOrganization(organizationId))) return new Response(null, { status: 403 })

  const destination = form?.get('returnTo')
  const returnTo = destination === '/notes-de-frais' || destination === '/notes-de-frais/tableau-de-bord'
    ? destination
    : '/contacts'
  return redirectAfterPost(returnTo)
}
