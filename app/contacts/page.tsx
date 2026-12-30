import Link from 'next/link'
import { redirect } from 'next/navigation'
import { contactSources, listContacts, readContactSearch } from '../../lib/contacts'
import { getDb } from '../../lib/db'
import { getSession } from '../../lib/session'
import { WorkspaceNav } from '../workspace-nav'

export default async function ContactsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const session = await getSession()
  if (!session) redirect('/connexion')

  const db = getDb()
  const { organizationId } = session.membership
  const search = readContactSearch(await searchParams)
  const [{ contacts, total, page, pageCount }, organizations] = await Promise.all([
    listContacts(db, organizationId, search),
    db.collection<{ _id: string; name: string }>('organizations')
      .find({ _id: { $in: session.memberships.map((membership) => membership.organizationId) } })
      .sort({ name: 1 })
      .toArray(),
  ])
  const activeOrganization = organizations.find(({ _id }) => _id === organizationId)
  const hasFilters = Boolean(search.name || search.email || search.source || search.date)

  function pageHref(pageNumber: number) {
    const query = new URLSearchParams({ page: String(pageNumber) })
    for (const key of ['name', 'email', 'source', 'date'] as const) {
      if (search[key]) query.set(key, search[key])
    }
    return `/contacts?${query}`
  }

  return (
    <main>
      <WorkspaceNav section="contacts" canViewExpenses={session.membership.role === 'salarie'} />
      <h1>Contacts</h1>
      <p>{activeOrganization?.name}</p>
      <div className="contact-actions">
        <Link href="/contacts/nouveau">Ajouter un contact</Link>
        {organizations.length > 1 && (
          <form action="/auth/company" method="post">
            <label>
              Entreprise
              {' '}
              <select name="organizationId" defaultValue={organizationId}>
                {organizations.map(({ _id, name }) => <option key={_id} value={_id}>{name}</option>)}
              </select>
            </label>
            {' '}
            <button type="submit">Changer</button>
          </form>
        )}
      </div>
      <form key={pageHref(1)} className="contact-filters" action="/contacts" method="get">
        <label>
          Nom
          <input name="name" type="search" defaultValue={search.name} maxLength={120} />
        </label>
        <label>
          Adresse e-mail
          <input name="email" type="search" defaultValue={search.email} maxLength={254} />
        </label>
        <label>
          Source
          <select name="source" defaultValue={search.source}>
            <option value="">Toutes les sources</option>
            {contactSources.map((source) => <option key={source} value={source}>{source}</option>)}
          </select>
        </label>
        <label>
          Date de création (UTC)
          <input name="date" type="date" defaultValue={search.date} />
        </label>
        <div className="contact-filter-actions">
          <button type="submit">Rechercher</button>
          {hasFilters && <Link href="/contacts">Réinitialiser</Link>}
        </div>
      </form>
      {contacts.length === 0 ? <p>Aucun contact.</p> : (
        <>
          <p>{`${total} ${total > 1 ? 'contacts' : 'contact'}`}</p>
          <table>
            <thead>
              <tr>
                <th scope="col">Nom</th>
                <th scope="col">E-mail</th>
                <th scope="col">Source</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {contacts.map((contact) => (
                <tr key={contact.id}>
                  <td>{contact.name}</td>
                  <td>{contact.email}</td>
                  <td>{contact.source}</td>
                  <td>
                    <Link href={`/contacts/${contact.id}/modifier`} aria-label={`Modifier le contact ${contact.name}`}>
                      Modifier
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {pageCount > 1 && (
            <nav className="contact-actions" aria-label="Pagination des contacts">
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
