import { redirect } from 'next/navigation'
import { getSession } from '../../../lib/session'
import { WorkspaceNav } from '../../workspace-nav'
import { ExpenseForm } from '../expense-form'

export default async function NewExpensePage({
  searchParams,
}: {
  searchParams: Promise<{ erreur?: string }>
}) {
  const session = await getSession()
  if (!session) redirect('/connexion')
  if (session.membership.role !== 'salarie') redirect('/contacts')

  const { erreur } = await searchParams

  return (
    <main>
      <WorkspaceNav section="expenses" role={session.membership.role} />
      <h1>Nouvelle note de frais</h1>
      <ExpenseForm action="/notes-de-frais/create" submitLabel="Enregistrer le brouillon" error={erreur} />
    </main>
  )
}
