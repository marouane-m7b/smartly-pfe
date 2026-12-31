import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getDb } from '../../lib/db'
import {
  expenseCategories,
  expenseStatuses,
  formatExpenseAmount,
  formatExpenseDate,
  isExpenseEditable,
  listExpenses,
  readExpenseSearch,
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
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const session = await getSession()
  if (!session) redirect('/connexion')
  const { organizationId, role } = session.membership

  const isEmployee = role === 'salarie'
  const isAccountant = role === 'comptable'
  const db = getDb()
  const params = await searchParams
  const search = readExpenseSearch(params, role)
  const [{ expenses, total, page, pageCount }, organizations] = await Promise.all([
    listExpenses(db, { organizationId, ownerId: session.userId, role }, search),
    isAccountant ? listMemberOrganizations(session.memberships) : [],
  ])
  const companyName = organizations.find(({ _id }) => _id === organizationId)?.name
  const hasFilters = Boolean(search.status !== search.defaultStatus || search.category || search.from || search.to)

  function pageHref(pageNumber: number) {
    const query = new URLSearchParams({ page: String(pageNumber) })
    for (const key of ['status', 'category', 'from', 'to'] as const) {
      if (search[key]) query.set(key, search[key])
    }
    return `/notes-de-frais?${query}`
  }

  return (
    <main>
      <WorkspaceNav section="expenses" role={role} />
      <h1>{headings[role]}</h1>
      {isEmployee && (
        <div className="contact-actions">
          <Link href="/notes-de-frais/nouvelle">Ajouter une note de frais</Link>
        </div>
      )}
      {!isEmployee && <p><Link href="/notes-de-frais/tableau-de-bord">Tableau de bord</Link></p>}
      {isAccountant && (
        <div className="contact-actions">
          {companyName && <strong>{companyName}</strong>}
          <OrganizationSwitcher organizations={organizations} activeId={organizationId} returnTo="/notes-de-frais" />
        </div>
      )}
      {isAccountant && params.succes === 'comptabilisee' && <p role="status">La note a été comptabilisée.</p>}
      <form key={pageHref(1)} className="contact-filters" action="/notes-de-frais" method="get">
        <label>
          Statut
          <select name="status" defaultValue={search.status}>
            {isEmployee && <option value="">Tous les statuts</option>}
            {search.statuses.map((status) => <option key={status} value={status}>{expenseStatuses[status]}</option>)}
          </select>
        </label>
        <label>
          Catégorie
          <select name="category" defaultValue={search.category}>
            <option value="">Toutes les catégories</option>
            {expenseCategories.map((category) => <option key={category} value={category}>{category}</option>)}
          </select>
        </label>
        <label>
          Du (UTC)
          <input name="from" type="date" defaultValue={search.from} />
        </label>
        <label>
          Au (UTC)
          <input name="to" type="date" defaultValue={search.to} />
        </label>
        <div className="contact-filter-actions">
          <button type="submit">Filtrer</button>
          {hasFilters && <Link href="/notes-de-frais">Réinitialiser</Link>}
        </div>
      </form>
      {search.invalidRange && <p role="alert">La date de début doit précéder ou être égale à la date de fin.</p>}
      {!search.invalidRange && expenses.length === 0 && (
        <p>{hasFilters ? 'Aucune note ne correspond aux filtres.' : emptyMessages[role]}</p>
      )}
      {expenses.length > 0 && (
        <>
          <p>{`${total} ${total > 1 ? 'notes' : 'note'}`}</p>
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
                      expense.status === 'approuvee' && (
                        <form action={`/notes-de-frais/${expense._id.toHexString()}/comptabiliser`} method="post">
                          <button type="submit" aria-label={`Comptabiliser la note ${expense.description}`}>
                            Comptabiliser
                          </button>
                        </form>
                      )
                    ) : (
                      <Link href={`/notes-de-frais/${expense._id.toHexString()}/examiner`}>Examiner</Link>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {pageCount > 1 && (
            <nav className="contact-actions" aria-label="Pagination des notes de frais">
              {page > 1 && <Link href={pageHref(page - 1)}>Précédente</Link>}
              <span>{`Page ${page} sur ${pageCount}`}</span>
              {page < pageCount && <Link href={pageHref(page + 1)}>Suivante</Link>}
            </nav>
          )}
        </>
      )}
    </main>
  )
}
