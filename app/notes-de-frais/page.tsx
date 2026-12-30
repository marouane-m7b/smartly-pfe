import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getDb } from '../../lib/db'
import {
  expenseStatuses,
  formatExpenseAmount,
  formatExpenseDate,
  isExpenseEditable,
  listOrganizationExpenses,
  listOwnExpenses,
} from '../../lib/expenses'
import { getSession, listMemberOrganizations } from '../../lib/session'
import { OrganizationSwitcher } from '../organization-switcher'
import { WorkspaceNav } from '../workspace-nav'

const headings = {
  salarie: 'Mes notes de frais',
  dirigeant: 'Notes à traiter',
  comptable: 'Notes à comptabiliser',
}

const emptyMessages = {
  salarie: 'Aucune note de frais.',
  dirigeant: 'Aucune note soumise.',
  comptable: 'Aucune note approuvée à comptabiliser.',
}

export default async function ExpensesPage({
  searchParams,
}: {
  searchParams: Promise<{ succes?: string }>
}) {
  const session = await getSession()
  if (!session) redirect('/connexion')
  const { organizationId, role } = session.membership

  const isEmployee = role === 'salarie'
  const isAccountant = role === 'comptable'
  const db = getDb()
  const [expenses, organizations, { succes }] = await Promise.all([
    isEmployee
      ? listOwnExpenses(db, { organizationId, ownerId: session.userId })
      : listOrganizationExpenses(db, organizationId, isAccountant ? 'approuvee' : 'soumise'),
    isAccountant ? listMemberOrganizations(session.memberships) : [],
    searchParams,
  ])
  const companyName = organizations.find(({ _id }) => _id === organizationId)?.name

  return (
    <main>
      <WorkspaceNav section="expenses" role={role} />
      <h1>{headings[role]}</h1>
      {isEmployee && (
        <div className="contact-actions">
          <Link href="/notes-de-frais/nouvelle">Ajouter une note de frais</Link>
        </div>
      )}
      {isAccountant && (
        <div className="contact-actions">
          {companyName && <strong>{companyName}</strong>}
          <OrganizationSwitcher organizations={organizations} activeId={organizationId} returnTo="/notes-de-frais" />
        </div>
      )}
      {isAccountant && succes === 'comptabilisee' && <p role="status">La note a été comptabilisée.</p>}
      {expenses.length === 0 ? <p>{emptyMessages[role]}</p> : (
        <table>
          <thead>
            <tr>
              <th scope="col">Référence</th>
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
                <td>{expense.reference ?? '—'}</td>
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
                  ) : isAccountant ? (
                    <form action={`/notes-de-frais/${expense._id.toHexString()}/comptabiliser`} method="post">
                      <button type="submit" aria-label={`Comptabiliser la note ${expense.description}`}>
                        Comptabiliser
                      </button>
                    </form>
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
