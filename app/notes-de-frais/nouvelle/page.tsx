import { redirect } from 'next/navigation'
import { expenseCategories, expenseErrors } from '../../../lib/expenses'
import { getSession } from '../../../lib/session'
import { WorkspaceNav } from '../../workspace-nav'

export default async function NewExpensePage({
  searchParams,
}: {
  searchParams: Promise<{ erreur?: string }>
}) {
  const session = await getSession()
  if (!session) redirect('/connexion')
  if (session.membership.role !== 'salarie') redirect('/contacts')

  const { erreur } = await searchParams
  const message = erreur && Object.hasOwn(expenseErrors, erreur)
    ? expenseErrors[erreur as keyof typeof expenseErrors]
    : null

  return (
    <main>
      <WorkspaceNav section="expenses" role={session.membership.role} />
      <h1>Nouvelle note de frais</h1>
      {message && <p role="alert">{message}</p>}
      <form className="stacked-form" action="/notes-de-frais/create" method="post">
        <label>
          Date
          <input name="date" type="date" required />
        </label>
        <label>
          Montant en dirhams
          <input name="amount" inputMode="decimal" maxLength={11} required />
        </label>
        <label>
          Catégorie
          <select name="category" defaultValue="" required>
            <option value="" disabled>Choisir une catégorie</option>
            {expenseCategories.map((category) => <option key={category} value={category}>{category}</option>)}
          </select>
        </label>
        <label>
          Description
          <textarea name="description" rows={3} maxLength={500} required />
        </label>
        <button type="submit">Enregistrer le brouillon</button>
      </form>
    </main>
  )
}
