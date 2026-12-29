import Link from 'next/link'
import { redirect } from 'next/navigation'
import { contactErrors, contactSources } from '../../../lib/contacts'
import { getSession } from '../../../lib/session'

export default async function NewContactPage({
  searchParams,
}: {
  searchParams: Promise<{ erreur?: string }>
}) {
  if (!(await getSession())) redirect('/connexion')

  const { erreur } = await searchParams
  const message = erreur && Object.hasOwn(contactErrors, erreur)
    ? contactErrors[erreur as keyof typeof contactErrors]
    : null

  return (
    <main>
      <Link href="/contacts">Retour aux contacts</Link>
      <h1>Nouveau contact</h1>
      {message && <p role="alert">{message}</p>}
      <form className="stacked-form" action="/contacts/create" method="post">
        <label>
          Nom (obligatoire)
          <input name="name" maxLength={120} required />
        </label>
        <label>
          Adresse e-mail
          <input name="email" type="email" maxLength={254} />
        </label>
        <label>
          Téléphone
          <input name="phone" type="tel" maxLength={40} />
        </label>
        <label>
          Source
          <select name="source">
            <option value="">Non renseignée</option>
            {contactSources.map((source) => <option key={source} value={source}>{source}</option>)}
          </select>
        </label>
        <label>
          Événement ou salon
          <input name="event" maxLength={120} aria-describedby="contact-event-help" />
          <small id="contact-event-help">Obligatoire si cette source est sélectionnée.</small>
        </label>
        <button type="submit">Créer le contact</button>
      </form>
    </main>
  )
}
