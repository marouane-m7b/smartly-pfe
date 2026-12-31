import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getDb } from '../../../lib/db'
import { approvedExpenseTotals, formatExpenseAmount, formatExpenseMonth } from '../../../lib/expenses'
import { getSession, listMemberOrganizations } from '../../../lib/session'
import { OrganizationSwitcher } from '../../organization-switcher'
import { WorkspaceNav } from '../../workspace-nav'

function TotalsTable({
  title,
  label,
  rows,
}: {
  title: string
  label: string
  rows: { key: string; title: string; total: bigint }[]
}) {
  return (
    <section>
      <h2>{title}</h2>
      <table>
        <thead>
          <tr>
            <th scope="col">{label}</th>
            <th scope="col">Total approuvé</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <td>{row.title}</td>
              <td>{formatExpenseAmount(row.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

export default async function ExpenseDashboardPage() {
  const session = await getSession()
  if (!session) redirect('/connexion')
  const { organizationId, role } = session.membership
  if (role === 'salarie') redirect('/notes-de-frais')

  const [{ byMonth, byCategory }, organizations] = await Promise.all([
    approvedExpenseTotals(getDb(), organizationId),
    listMemberOrganizations(session.memberships),
  ])
  const companyName = organizations.find(({ _id }) => _id === organizationId)?.name

  return (
    <main>
      <WorkspaceNav section="expenses" role={role} />
      <h1>Tableau de bord des notes de frais</h1>
      <div className="contact-actions">
        {companyName && <strong>{companyName}</strong>}
        <OrganizationSwitcher
          organizations={organizations}
          activeId={organizationId}
          returnTo="/notes-de-frais/tableau-de-bord"
        />
        <Link href="/notes-de-frais">Retour aux notes</Link>
      </div>
      {byMonth.length === 0 ? <p>Aucune note approuvée.</p> : (
        <>
          <TotalsTable
            title="Totaux par mois"
            label="Mois de la note (UTC)"
            rows={byMonth.map(([month, total]) => ({ key: month, title: formatExpenseMonth(month), total }))}
          />
          <TotalsTable
            title="Totaux par catégorie"
            label="Catégorie"
            rows={byCategory.map(({ category, total }) => ({ key: category, title: category, total }))}
          />
        </>
      )}
    </main>
  )
}
