import type { NextRequest } from 'next/server'
import { isSameOrigin, redirectAfterPost } from '../../../../lib/auth-response'
import { getDb } from '../../../../lib/db'
import { readExpenseRevision, reviewExpense } from '../../../../lib/expenses'
import { getSession } from '../../../../lib/session'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return new Response(null, { status: 403 })

  const session = await getSession()
  if (!session) return redirectAfterPost('/connexion')
  if (session.membership.role !== 'dirigeant') return new Response(null, { status: 403 })

  const { id } = await params
  const reviewPath = `/notes-de-frais/${encodeURIComponent(id)}/examiner`
  const form = await request.formData().catch(() => null)
  if (!form) return redirectAfterPost(reviewPath + '?erreur=invalid')

  const revision = readExpenseRevision(form)
  const decision = form.get('decision')
  if (revision === null || (decision !== 'approve' && decision !== 'reject')) {
    return redirectAfterPost(reviewPath + '?erreur=invalid')
  }

  const reason = form.get('refusalReason')
  const refusalReason = typeof reason === 'string' ? reason.trim() : ''
  if (decision === 'reject' && (!refusalReason || refusalReason.length > 500)) {
    return redirectAfterPost(reviewPath + '?erreur=refusal')
  }

  const result = await reviewExpense(getDb(), session.membership.organizationId, id, revision,
    decision === 'approve' ? { status: 'approuvee' } : { status: 'refusee', refusalReason },
  )
  if (result === 'missing') return new Response(null, { status: 404 })
  if (result === 'conflict') return redirectAfterPost(reviewPath + '?erreur=conflict')
  return redirectAfterPost('/notes-de-frais')
}
