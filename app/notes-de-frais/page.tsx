import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getDb } from '../../lib/db'
import {
  expenseStatuses,
  formatExpenseAmount,
  formatExpenseDate,
  isExpenseEditable,
  listOwnExpenses,
  listSubmittedExpenses,
} from '../../lib/expenses'
import { getSession } from '../../lib/session'
import { WorkspaceNav } from '../workspace-nav'

export default async function ExpensesPage() {
  const session = await getSession()
  if (!session) redirect('/connexion')
  const { organizationId, role } = session.membership
  if (role === 'comptable') redirect('/contacts')

  const isEmployee = role === 'salarie'
  const db = getDb()
  const expenses = isEmployee
    ? await listOwnExpenses(db, { organizationId, ownerId: session.userId })
    : await listSubmittedExpenses(db, organizationId)

  return (
    <main>
      <WorkspaceNav section="expenses" role={role} />
      <h1>{isEmployee ? 'Mes notes de frais' : 'Notes à traiter'}</h1>
      {isEmployee && (
        <div className="contact-actions">
          <Link href="/notes-de-frais/nouvelle">Ajouter une note de frais</Link>
        </div>
      )}
      {expenses.length === 0 ? <p>{isEmployee ? 'Aucune note de frais.' : 'Aucune note soumise.'}</p> : (
        <table>
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Montant</th>
              <th scope="col">Catégorie</th>
              <th scope="col">Description</th>
              <th scope="col">Statut</th>
              {!isEmployee && <th scope="col">Salarié</th>}
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {expenses.map((expense) => (
              <tr key={expense._id.toHexString()}>
                <td>{formatExpenseDate(expense.date)}</td>
                <td>{formatExpenseAmount(expense.amountInCents)}</td>
                <td>{expense.category}</td>
                <td>{expense.description}</td>
                <td>
                  {expenseStatuses[expense.status]}
                  {expense.refusalReason && <div>{expense.refusalReason}</div>}
                </td>
                {!isEmployee && <td>{expense.ownerId}</td>}
                <td>
                  {isEmployee ? (
                    <div className="expense-actions">
                      {isExpenseEditable(expense.status) && (
                        <Link href={`/notes-de-frais/${expense._id.toHexString()}/modifier`}>Modifier</Link>
                      )}
                      {expense.status === 'brouillon' && (
                        <form action={`/notes-de-frais/${expense._id.toHexString()}/soumettre`} method="post">
                          <button type="submit" aria-label={`Soumettre la note ${expense.description}`}>Soumettre</button>
                        </form>
                      )}
                    </div>
                  ) : (
                    <Link href={`/notes-de-frais/${expense._id.toHexString()}/examiner`}>Examiner</Link>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  )
}
