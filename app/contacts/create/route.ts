import type { NextRequest } from 'next/server'
import { isSameOrigin, redirectAfterPost } from '../../../lib/auth-response'
import { createContact, readContactForm } from '../../../lib/contacts'
import { getDb } from '../../../lib/db'
import { getSession } from '../../../lib/session'

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return new Response(null, { status: 403 })

  const session = await getSession()
  if (!session) return redirectAfterPost('/connexion')

  const form = await request.formData().catch(() => null)
  if (!form) return redirectAfterPost('/contacts/nouveau?erreur=invalid')

  const input = readContactForm(form)
  if ('error' in input) return redirectAfterPost(`/contacts/nouveau?erreur=${input.error}`)

  const result = await createContact(getDb(), session.membership.organizationId, input.fields)
  return redirectAfterPost(result === 'created' ? '/contacts' : '/contacts/nouveau?erreur=duplicate')
}
