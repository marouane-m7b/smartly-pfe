import type { Db } from 'mongodb'

type Contact = {
  name: string
  email: string
  source: string
}

type StoredContact = Contact & {
  organizationId: string
}

export async function listContacts(db: Db, organizationId: string): Promise<Contact[]> {
  if (typeof organizationId !== 'string' || organizationId.trim() === '') {
    throw new Error('Une entreprise est requise pour lire les contacts.')
  }

  return db.collection<StoredContact>('contacts')
    .find<Contact>({ organizationId }, {
      projection: { _id: 0, name: 1, email: 1, source: 1 },
    })
    .sort({ name: 1, _id: 1 })
    .toArray()
}
