import { notFound, redirect } from 'next/navigation'
import { getContact } from '../../../../lib/contacts'
import { getDb } from '../../../../lib/db'
import { getSession } from '../../../../lib/session'
import { WorkspaceNav } from '../../../workspace-nav'
import { ContactForm } from '../../contact-form'

export default async function EditContactPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ erreur?: string }>
}) {
  const session = await getSession()
  if (!session) redirect('/connexion')

  const [{ id }, { erreur }] = await Promise.all([params, searchParams])
  const contact = await getContact(getDb(), session.membership.organizationId, id)
  if (!contact) notFound()

  return (
    <main>
      <WorkspaceNav section="contacts" canViewExpenses={session.membership.role === 'salarie'} />
      <h1>Modifier le contact</h1>
      <ContactForm
        action={`/contacts/${id}/update`}
        submitLabel="Enregistrer les modifications"
        error={erreur}
        contact={contact}
      />
    </main>
  )
}
