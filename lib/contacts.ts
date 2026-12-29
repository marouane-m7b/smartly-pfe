import { MongoServerError, ObjectId, type Db } from 'mongodb'

export const eventSource = 'Événement ou salon'
export const contactSources = ['LinkedIn', 'Site web', 'Recommandation', eventSource] as const
type ContactSource = typeof contactSources[number]

export type ContactFields = {
  name: string
  email?: string
  phone?: string
  source?: ContactSource
  event?: string
}

type StoredContact = ContactFields & {
  organizationId: string
  createdAt?: Date
}

export const contactErrors = {
  invalid: 'Vérifiez les données du formulaire.',
  name: 'Le nom est obligatoire.',
  email: 'Saisissez une adresse e-mail valide.',
  source: 'Sélectionnez une source valide.',
  event: 'Précisez le nom de l’événement ou du salon.',
  duplicate: 'Cette adresse e-mail est déjà utilisée dans votre entreprise.',
}

type ContactError = keyof typeof contactErrors

function isDuplicateEmail(error: unknown) {
  return error instanceof MongoServerError && error.code === 11000 && error.keyPattern?.email === 1
}

export function readContactForm(form: FormData): { fields: ContactFields } | { error: ContactError } {
  const raw = ['name', 'email', 'phone', 'source', 'event'].map((field) => form.get(field))
  if (raw.some((value) => value !== null && typeof value !== 'string')) return { error: 'invalid' }

  const [name, email, phone, source, event] = raw.map((value) => typeof value === 'string' ? value.trim() : '')
  if (!name) return { error: 'name' }
  if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return { error: 'email' }
  if (name.length > 120 || phone.length > 40 || event.length > 120) return { error: 'invalid' }

  const selectedSource = contactSources.find((choice) => choice === source)
  if (source && !selectedSource) return { error: 'source' }
  if (selectedSource === eventSource && !event) return { error: 'event' }

  return {
    fields: {
      name,
      ...(email && { email: email.toLowerCase() }),
      ...(phone && { phone }),
      ...(selectedSource && { source: selectedSource }),
      ...(selectedSource === eventSource && { event }),
    },
  }
}

export async function createContact(db: Db, organizationId: string, fields: ContactFields) {
  try {
    await db.collection<StoredContact>('contacts').insertOne({
      ...fields,
      organizationId,
      createdAt: new Date(),
    })
    return 'created'
  } catch (error) {
    if (isDuplicateEmail(error)) return 'duplicate'
    throw error
  }
}

export async function getContact(db: Db, organizationId: string, id: string) {
  if (!ObjectId.isValid(id)) return null

  return db.collection<StoredContact>('contacts').findOne<ContactFields>(
    { _id: new ObjectId(id), organizationId },
    { projection: { _id: 0, name: 1, email: 1, phone: 1, source: 1, event: 1 } },
  )
}

export async function updateContact(db: Db, organizationId: string, id: string, fields: ContactFields) {
  if (!ObjectId.isValid(id)) return 'missing'

  const optionalKeys = ['email', 'phone', 'source', 'event'] as const
  const unset = Object.fromEntries(
    optionalKeys.filter((key) => fields[key] === undefined).map((key) => [key, ''] as const),
  )

  try {
    const result = await db.collection<StoredContact>('contacts').updateOne(
      { _id: new ObjectId(id), organizationId },
      { $set: fields, $unset: unset },
    )
    return result.matchedCount === 1 ? 'updated' : 'missing'
  } catch (error) {
    if (isDuplicateEmail(error)) return 'duplicate'
    throw error
  }
}

export async function listContacts(db: Db, organizationId: string) {
  if (typeof organizationId !== 'string' || organizationId.trim() === '') {
    throw new Error('Une entreprise est requise pour lire les contacts.')
  }

  const contacts = await db.collection<StoredContact>('contacts')
    .find({ organizationId }, {
      projection: { name: 1, email: 1, source: 1 },
    })
    .sort({ name: 1, _id: 1 })
    .toArray()

  return contacts.map(({ _id, name, email, source }) => ({ id: _id.toHexString(), name, email, source }))
}
