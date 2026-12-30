import type { NextRequest } from 'next/server'
import { isSameOrigin, redirectAfterPost } from '../../../../lib/auth-response'
import { getDb } from '../../../../lib/db'
import { editExpense, readExpenseForm, readExpenseRevision } from '../../../../lib/expenses'
import { getSession } from '../../../../lib/session'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return new Response(null, { status: 403 })

  const session = await getSession()
  if (!session) return redirectAfterPost('/connexion')
  if (session.membership.role !== 'salarie') return new Response(null, { status: 403 })

  const { id } = await params
  const editPath = `/notes-de-frais/${encodeURIComponent(id)}/modifier`
  const form = await request.formData().catch(() => null)
  if (!form) return redirectAfterPost(editPath + '?erreur=invalid')
  const revision = readExpenseRevision(form)
  if (revision === null) return redirectAfterPost(editPath + '?erreur=invalid')

  const input = readExpenseForm(form)
  if ('error' in input) return redirectAfterPost(editPath + '?erreur=' + input.error)

  const result = await editExpense(getDb(), {
    organizationId: session.membership.organizationId,
    ownerId: session.userId,
  }, id, revision, input.fields)
  if (result === 'missing') return new Response(null, { status: 404 })
  if (result === 'conflict') return redirectAfterPost(editPath + '?erreur=conflict')
  return redirectAfterPost('/notes-de-frais')
}
