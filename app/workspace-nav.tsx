import Link from 'next/link'
import type { Role } from '../lib/session'

export function WorkspaceNav({
  section,
  role,
}: {
  section: 'contacts' | 'expenses'
  role: Role
}) {
  return (
    <nav className="workspace-nav" aria-label="Navigation principale">
      <Link href="/contacts" aria-current={section === 'contacts' ? 'location' : undefined}>
        Contacts
      </Link>
      {role !== 'comptable' && (
        <Link href="/notes-de-frais" aria-current={section === 'expenses' ? 'location' : undefined}>
          {role === 'salarie' ? 'Mes notes de frais' : 'Notes à traiter'}
        </Link>
      )}
      <form action="/auth/logout" method="post">
        <button type="submit">Se déconnecter</button>
      </form>
    </nav>
  )
}
