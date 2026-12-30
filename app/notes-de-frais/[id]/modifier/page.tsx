import { notFound, redirect } from 'next/navigation'
import { getDb } from '../../../../lib/db'
import { expenseErrors, getOwnExpense, isExpenseEditable } from '../../../../lib/expenses'
import { getSession } from '../../../../lib/session'
import { WorkspaceNav } from '../../../workspace-nav'
import { ExpenseForm } from '../../expense-form'

export default async function EditExpensePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ erreur?: string }>
}) {
  const session = await getSession()
  if (!session) redirect('/connexion')
  if (session.membership.role !== 'salarie') redirect('/notes-de-frais')

  const [{ id }, { erreur }] = await Promise.all([params, searchParams])
  const expense = await getOwnExpense(getDb(), {
    organizationId: session.membership.organizationId,
    ownerId: session.userId,
  }, id)
  if (!expense) notFound()

  return (
    <main>
      <WorkspaceNav section="expenses" role={session.membership.role} />
      <h1>Modifier la note de frais</h1>
      {expense.refusalReason && <p>Motif du refus : {expense.refusalReason}</p>}
      {isExpenseEditable(expense.status) ? (
        <ExpenseForm
          action={`/notes-de-frais/${id}/enregistrer`}
          submitLabel="Enregistrer les modifications"
          error={erreur}
          expense={expense}
        />
      ) : (
        <p role={erreur === 'conflict' ? 'alert' : undefined}>
          {erreur === 'conflict' ? expenseErrors.conflict : 'Cette note ne peut plus être modifiée.'}
        </p>
      )}
    </main>
  )
}
