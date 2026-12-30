import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getDb } from '../../lib/db'
import { listOwnExpenses, listSubmittedExpenses } from '../../lib/expenses'
import { getSession } from '../../lib/session'
import { WorkspaceNav } from '../workspace-nav'

const amountFormat = new Intl.NumberFormat('fr-MA', { style: 'currency', currency: 'MAD', currencyDisplay: 'code' })
const dateFormat = new Intl.DateTimeFormat('fr-MA', { dateStyle: 'short', timeZone: 'UTC' })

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
              <th scope="col">{isEmployee ? 'Actions' : 'Salarié'}</th>
            </tr>
          </thead>
          <tbody>
            {expenses.map((expense) => (
              <tr key={expense._id.toHexString()}>
                <td>{dateFormat.format(expense.date)}</td>
                <td>{amountFormat.format(expense.amountInCents / 100)}</td>
                <td>{expense.category}</td>
                <td>{expense.description}</td>
                <td>{expense.status === 'brouillon' ? 'Brouillon' : 'Soumise'}</td>
                <td>
                  {isEmployee
                    ? expense.status === 'brouillon' && (
                        <form action={`/notes-de-frais/${expense._id.toHexString()}/soumettre`} method="post">
                          <button type="submit" aria-label={`Soumettre la note ${expense.description}`}>Soumettre</button>
                        </form>
                      )
                    : expense.ownerId}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  )
}
