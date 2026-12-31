import { contactErrors, contactSources, type ContactFields } from '../../lib/contacts'

export function ContactForm({
  action,
  expectedOrganizationId,
  submitLabel,
  error,
  contact,
}: {
  action: string
  expectedOrganizationId?: string
  submitLabel: string
  error?: string
  contact?: ContactFields
}) {
  const message = error && Object.hasOwn(contactErrors, error)
    ? contactErrors[error as keyof typeof contactErrors]
    : null

  return (
    <>
      {message && <p role="alert">{message}</p>}
      <form className="stacked-form" action={action} method="post">
        {expectedOrganizationId && <input type="hidden" name="expectedOrganizationId" value={expectedOrganizationId} />}
        <label>
          Nom (obligatoire)
          <input name="name" maxLength={120} defaultValue={contact?.name} required />
        </label>
        <label>
          Adresse e-mail
          <input name="email" type="email" maxLength={254} defaultValue={contact?.email} />
        </label>
        <label>
          Téléphone
          <input name="phone" type="tel" maxLength={40} defaultValue={contact?.phone} />
        </label>
        <label>
          Source
          <select name="source" defaultValue={contact?.source ?? ''}>
            <option value="">Non renseignée</option>
            {contactSources.map((source) => <option key={source} value={source}>{source}</option>)}
          </select>
        </label>
        <label>
          Événement ou salon
          <input name="event" maxLength={120} defaultValue={contact?.event} aria-describedby="contact-event-help" />
          <small id="contact-event-help">Obligatoire si cette source est sélectionnée.</small>
        </label>
        <button type="submit">{submitLabel}</button>
      </form>
    </>
  )
}
