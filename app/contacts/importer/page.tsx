import { redirect } from 'next/navigation'
import { getSession } from '../../../lib/session'
import { WorkspaceNav } from '../../workspace-nav'
import { ImportForm } from './import-form'

export default async function ImportContactsPage() {
  const session = await getSession()
  if (!session) redirect('/connexion')

  return (
    <main>
      <WorkspaceNav section="contacts" role={session.membership.role} />
      <h1>Importer des contacts</h1>
      <p>En-tête attendu <code>nom,email,telephone,source,evenement</code></p>
      <p>Utilisez la virgule comme séparateur. Maximum de 256 Kio et 2 000 contacts.</p>
      <ImportForm organizationId={session.membership.organizationId} />
    </main>
  )
}
