import type { NextRequest } from 'next/server'
import { isSameOrigin, redirectAfterPost } from '../../../../lib/auth-response'
import { getDb } from '../../../../lib/db'
import { accountExpense } from '../../../../lib/expenses'
import { getSession } from '../../../../lib/session'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return new Response(null, { status: 403 })

  const session = await getSession()
  if (!session) return redirectAfterPost('/connexion')
  if (session.membership.role !== 'comptable') return new Response(null, { status: 403 })

  const { id } = await params
  const result = await accountExpense(getDb(), session.membership.organizationId, session.userId, id)
  if (result === 'missing') return new Response(null, { status: 404 })
  if (result === 'alreadyAccounted') {
    return new Response('Cette note a déjà été comptabilisée.', { status: 409 })
  }
  return redirectAfterPost('/notes-de-frais?succes=comptabilisee')
}
