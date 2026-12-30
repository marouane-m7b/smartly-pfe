import type { NextRequest } from 'next/server'
import { isSameOrigin, redirectAfterPost } from '../../../lib/auth-response'
import { getDb } from '../../../lib/db'
import { createExpenseDraft, readExpenseForm } from '../../../lib/expenses'
import { getSession } from '../../../lib/session'

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return new Response(null, { status: 403 })

  const session = await getSession()
  if (!session) return redirectAfterPost('/connexion')
  if (session.membership.role !== 'salarie') return new Response(null, { status: 403 })

  const form = await request.formData().catch(() => null)
  if (!form) return redirectAfterPost('/notes-de-frais/nouvelle?erreur=invalid')

  const input = readExpenseForm(form)
  if ('error' in input) return redirectAfterPost(`/notes-de-frais/nouvelle?erreur=${input.error}`)

  await createExpenseDraft(getDb(), {
    organizationId: session.membership.organizationId,
    ownerId: session.userId,
  }, input.fields)
  return redirectAfterPost('/notes-de-frais')
}
