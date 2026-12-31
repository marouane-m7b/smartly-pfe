import { redirect } from 'next/navigation'
import { getSession } from '../../../lib/session'
import { WorkspaceNav } from '../../workspace-nav'
import { ContactForm } from '../contact-form'

export default async function NewContactPage({
  searchParams,
}: {
  searchParams: Promise<{ erreur?: string }>
}) {
  const session = await getSession()
  if (!session) redirect('/connexion')

  const { erreur } = await searchParams
  return (
    <main>
      <WorkspaceNav section="contacts" role={session.membership.role} />
      <h1>Nouveau contact</h1>
      <ContactForm expectedOrganizationId={session.membership.organizationId} action="/contacts/create" submitLabel="Créer le contact" error={erreur} />
    </main>
  )
}
