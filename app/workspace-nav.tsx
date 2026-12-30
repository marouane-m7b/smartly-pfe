import Link from 'next/link'
import type { Role } from '../lib/session'

const expenseLabels: Record<Role, string> = {
  salarie: 'Mes notes de frais',
  dirigeant: 'Notes à traiter',
  comptable: 'Notes à comptabiliser',
}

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
      <Link href="/notes-de-frais" aria-current={section === 'expenses' ? 'location' : undefined}>
        {expenseLabels[role]}
      </Link>
      <form action="/auth/logout" method="post">
        <button type="submit">Se déconnecter</button>
      </form>
    </nav>
  )
}
