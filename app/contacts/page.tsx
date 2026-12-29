import Link from 'next/link'
import { redirect } from 'next/navigation'
import { listContacts } from '../../lib/contacts'
import { getDb } from '../../lib/db'
import { getSession } from '../../lib/session'

export default async function ContactsPage() {
  const session = await getSession()
  if (!session) redirect('/connexion')

  const db = getDb()
  const { organizationId } = session.membership
  const [contacts, organizations] = await Promise.all([
    listContacts(db, organizationId),
    db.collection<{ _id: string; name: string }>('organizations')
      .find({ _id: { $in: session.memberships.map((membership) => membership.organizationId) } })
      .sort({ name: 1 })
      .toArray(),
  ])
  const activeOrganization = organizations.find(({ _id }) => _id === organizationId)

  return (
    <main>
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
        <form action="/auth/logout" method="post">
          <button type="submit">Se déconnecter</button>
        </form>
      </div>
      {contacts.length === 0 && <p>Aucun contact.</p>}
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
    </main>
  )
}
