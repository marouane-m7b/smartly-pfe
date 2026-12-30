import type { NextRequest } from 'next/server'
import { isSameOrigin, redirectAfterPost } from '../../../../lib/auth-response'
import { getDb } from '../../../../lib/db'
import { submitExpense } from '../../../../lib/expenses'
import { getSession } from '../../../../lib/session'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return new Response(null, { status: 403 })

  const session = await getSession()
  if (!session) return redirectAfterPost('/connexion')
  if (session.membership.role !== 'salarie') return new Response(null, { status: 403 })

  const { id } = await params
  const result = await submitExpense(getDb(), {
    organizationId: session.membership.organizationId,
    ownerId: session.userId,
  }, id)

  if (result === 'missing') return new Response(null, { status: 404 })
  if (result === 'invalidStatus') return new Response('Cette note ne peut plus être soumise.', { status: 409 })
  return redirectAfterPost('/notes-de-frais')
}
