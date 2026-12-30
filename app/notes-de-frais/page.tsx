import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getDb } from '../../lib/db'
import { listOwnExpenses } from '../../lib/expenses'
import { getSession } from '../../lib/session'
import { WorkspaceNav } from '../workspace-nav'

const amountFormat = new Intl.NumberFormat('fr-MA', { style: 'currency', currency: 'MAD', currencyDisplay: 'code' })
const dateFormat = new Intl.DateTimeFormat('fr-MA', { dateStyle: 'short', timeZone: 'UTC' })

export default async function ExpensesPage() {
  const session = await getSession()
  if (!session) redirect('/connexion')
  if (session.membership.role !== 'salarie') redirect('/contacts')

  const expenses = await listOwnExpenses(getDb(), {
    organizationId: session.membership.organizationId,
    ownerId: session.userId,
  })

  return (
    <main>
      <WorkspaceNav section="expenses" canViewExpenses />
      <h1>Mes notes de frais</h1>
      <div className="contact-actions">
        <Link href="/notes-de-frais/nouvelle">Ajouter une note de frais</Link>
      </div>
      {expenses.length === 0 ? <p>Aucune note de frais.</p> : (
        <table>
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Montant</th>
              <th scope="col">Catégorie</th>
              <th scope="col">Description</th>
              <th scope="col">Statut</th>
            </tr>
          </thead>
          <tbody>
            {expenses.map((expense) => (
              <tr key={expense._id.toHexString()}>
                <td>{dateFormat.format(expense.date)}</td>
                <td>{amountFormat.format(expense.amountInCents / 100)}</td>
                <td>{expense.category}</td>
                <td>{expense.description}</td>
                <td>Brouillon</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  )
}
