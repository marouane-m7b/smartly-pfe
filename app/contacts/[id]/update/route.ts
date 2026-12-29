import type { NextRequest } from 'next/server'
import { isSameOrigin, redirectAfterPost } from '../../../../lib/auth-response'
import { getContact, readContactForm, updateContact } from '../../../../lib/contacts'
import { getDb } from '../../../../lib/db'
import { getSession } from '../../../../lib/session'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return new Response(null, { status: 403 })

  const session = await getSession()
  if (!session) return redirectAfterPost('/connexion')

  const db = getDb()
  const { organizationId } = session.membership
  const { id } = await params
  const form = await request.formData().catch(() => null)
  const input = form ? readContactForm(form) : { error: 'invalid' }

  if ('error' in input) {
    const contact = await getContact(db, organizationId, id)
    if (!contact) return new Response(null, { status: 404 })
    return redirectAfterPost(`/contacts/${id}/modifier?erreur=${input.error}`)
  }

  const result = await updateContact(db, organizationId, id, input.fields)
  if (result === 'missing') return new Response(null, { status: 404 })
  return redirectAfterPost(result === 'updated' ? '/contacts' : `/contacts/${id}/modifier?erreur=duplicate`)
}
