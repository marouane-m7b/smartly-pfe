import type { NextRequest } from 'next/server'
import { isSameOrigin } from '../../../../lib/auth-response'
import { importContacts, maxContactCsvBytes } from '../../../../lib/contact-csv'
import { getDb } from '../../../../lib/db'
import { getSession } from '../../../../lib/session'

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return Response.json({ error: 'Origine du formulaire invalide.' }, { status: 403 })

  const session = await getSession()
  if (!session) return Response.json({ error: 'Reconnectez-vous pour importer un fichier.' }, { status: 401 })
  if (request.headers.get('X-Expected-Organization') !== session.membership.organizationId) {
    return Response.json({ error: 'L’entreprise active a changé. Vérifiez l’entreprise et rouvrez la page d’import.' }, { status: 409 })
  }
  if (!request.body) return Response.json({ error: 'Sélectionnez un fichier CSV.' }, { status: 400 })

  const reader = request.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let size = 0
  let text = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maxContactCsvBytes) {
        await reader.cancel().catch(() => {})
        return Response.json({ error: 'Le fichier dépasse 256 Kio.' }, { status: 413 })
      }
      text += decoder.decode(value, { stream: true })
    }
    text += decoder.decode()
  } catch {
    await reader.cancel().catch(() => {})
    return Response.json({ error: 'Le fichier doit être encodé en UTF-8.' }, { status: 400 })
  } finally {
    reader.releaseLock()
  }

  const result = await importContacts(getDb(), session.membership.organizationId, text)
  return 'error' in result ? Response.json(result, { status: 400 }) : Response.json(result.report)
}
