import Link from 'next/link'

export function WorkspaceNav({
  section,
  canViewExpenses,
}: {
  section: 'contacts' | 'expenses'
  canViewExpenses: boolean
}) {
  return (
    <nav className="workspace-nav" aria-label="Navigation principale">
      <Link href="/contacts" aria-current={section === 'contacts' ? 'location' : undefined}>
        Contacts
      </Link>
      {canViewExpenses && (
        <Link href="/notes-de-frais" aria-current={section === 'expenses' ? 'location' : undefined}>
          Mes notes de frais
        </Link>
      )}
      <form action="/auth/logout" method="post">
        <button type="submit">Se déconnecter</button>
      </form>
    </nav>
  )
}
