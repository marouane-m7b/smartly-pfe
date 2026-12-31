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

  if (form.get('expectedOrganizationId') !== session.membership.organizationId) {
    return new Response('L’entreprise active a changé. Revenez aux contacts et vérifiez l’entreprise avant de réessayer.', { status: 409 })
  }

  const input = readContactForm(form)
  if ('error' in input) return redirectAfterPost(`/contacts/nouveau?erreur=${input.error}`)

  const result = await createContact(getDb(), session.membership.organizationId, input.fields)
  return redirectAfterPost(result === 'created' ? '/contacts' : '/contacts/nouveau?erreur=duplicate')
}
