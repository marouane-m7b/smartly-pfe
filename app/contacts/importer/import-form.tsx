'use client'

import { useState, type FormEvent } from 'react'
import type { ContactImportReport } from '../../../lib/contact-csv'

const labels = { created: 'Créé', skipped: 'Ignoré', rejected: 'Rejeté' }

export function ImportForm({ organizationId }: { organizationId: string }) {
  const [report, setReport] = useState<ContactImportReport | null>(null)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const file = form.get('csv')
    if (!(file instanceof File) || file.size === 0) {
      setError('Sélectionnez un fichier CSV.')
      return
    }

    setError('')
    setReport(null)
    setPending(true)
    try {
      const response = await fetch('/contacts/importer/csv', {
        method: 'POST',
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'X-Expected-Organization': String(form.get('expectedOrganizationId')),
        },
        body: file,
      })
      const result: ContactImportReport | { error: string } = await response.json()
      if ('error' in result) setError(result.error)
      else if (response.ok) setReport(result)
    } catch {
      setError('L’import a échoué. Réessayez avec le même fichier.')
    } finally {
      setPending(false)
    }
  }

  return (
    <>
      <form className="stacked-form" onSubmit={submit} aria-busy={pending}>
        <input type="hidden" name="expectedOrganizationId" value={organizationId} />
        <label>
          Fichier CSV encodé en UTF-8
          <input name="csv" type="file" accept=".csv,text/csv" required disabled={pending} />
        </label>
        <button type="submit" disabled={pending}>{pending ? 'Import en cours…' : 'Importer'}</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {report && (
        <section>
          <h2>Résultat de l’import</h2>
          <p role="status">
            {`${report.counts.created} créé(s), ${report.counts.skipped} ignoré(s), ${report.counts.rejected} rejeté(s).`}
          </p>
          <table>
            <thead>
              <tr>
                <th scope="col">Ligne</th>
                <th scope="col">Résultat</th>
                <th scope="col">Motif</th>
              </tr>
            </thead>
            <tbody>
              {report.rows.map(({ line, status, reason }) => (
                <tr key={line}>
                  <td>{line}</td>
                  <td>{labels[status]}</td>
                  <td>{reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  )
}
