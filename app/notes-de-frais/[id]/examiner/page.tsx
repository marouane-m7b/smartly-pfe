import { notFound, redirect } from 'next/navigation'
import { getDb } from '../../../../lib/db'
import { expenseErrors, expenseStatuses, formatExpenseAmount, formatExpenseDate, getExpenseForReview } from '../../../../lib/expenses'
import { getSession } from '../../../../lib/session'
import { WorkspaceNav } from '../../../workspace-nav'

const messages = {
  invalid: 'Choisissez une décision valide.',
  refusal: 'Indiquez un motif de refus de 1 à 500 caractères.',
  conflict: expenseErrors.conflict,
}

export default async function ReviewExpensePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ erreur?: string }>
}) {
  const session = await getSession()
  if (!session) redirect('/connexion')
  if (session.membership.role !== 'dirigeant') redirect('/notes-de-frais')

  const [{ id }, { erreur }] = await Promise.all([params, searchParams])
  const expense = await getExpenseForReview(getDb(), session.membership.organizationId, id)
  if (!expense) notFound()
  const message = erreur && Object.hasOwn(messages, erreur) ? messages[erreur as keyof typeof messages] : null

  return (
    <main>
      <WorkspaceNav section="expenses" role={session.membership.role} />
      <h1>Examiner la note de frais</h1>
      {message && <p role="alert">{message}</p>}
      <dl>
        {expense.reference && <><dt>Référence</dt><dd>{expense.reference}</dd></>}
        <dt>Salarié</dt><dd>{expense.ownerId}</dd>
        <dt>Date</dt><dd>{formatExpenseDate(expense.date)}</dd>
        <dt>Montant</dt><dd>{formatExpenseAmount(expense.amountInCents)}</dd>
        <dt>Catégorie</dt><dd>{expense.category}</dd>
        <dt>Description</dt><dd>{expense.description}</dd>
        <dt>Statut</dt><dd>{expenseStatuses[expense.status]}</dd>
        {expense.refusalReason && <><dt>Motif du refus</dt><dd>{expense.refusalReason}</dd></>}
      </dl>
      {expense.status === 'soumise' && (
        <form className="stacked-form" action={`/notes-de-frais/${id}/decider`} method="post">
          <input type="hidden" name="revision" value={expense.revision ?? 0} />
          <label>
            Motif du refus (obligatoire en cas de refus)
            <textarea name="refusalReason" rows={3} maxLength={500} />
          </label>
          <div className="contact-actions">
            <button type="submit" name="decision" value="approve">Approuver</button>
            <button type="submit" name="decision" value="reject">Refuser</button>
          </div>
        </form>
      )}
    </main>
  )
}
