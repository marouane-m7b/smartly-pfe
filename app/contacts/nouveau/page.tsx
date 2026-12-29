import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getSession } from '../../../lib/session'
import { ContactForm } from '../contact-form'

export default async function NewContactPage({
  searchParams,
}: {
  searchParams: Promise<{ erreur?: string }>
}) {
  if (!(await getSession())) redirect('/connexion')

  const { erreur } = await searchParams
  return (
    <main>
      <Link href="/contacts">Retour aux contacts</Link>
      <h1>Nouveau contact</h1>
      <ContactForm action="/contacts/create" submitLabel="Créer le contact" error={erreur} />
    </main>
  )
}
