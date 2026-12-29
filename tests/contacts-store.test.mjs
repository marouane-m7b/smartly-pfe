import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { MongoClient } from 'mongodb'
import { ensureContactIndexes } from '../lib/contact-indexes.mjs'
import { listContacts } from '../lib/contacts.ts'

test('la lecture retourne uniquement les contacts de l’entreprise demandée', async (t) => {
  const client = new MongoClient(process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017', {
    serverSelectionTimeoutMS: 5_000,
  })
  const db = client.db(`smartly_test_${randomUUID()}`)
  t.after(async () => {
    try {
      await db.dropDatabase()
    } finally {
      await client.close()
    }
  })

  const sara = { name: 'Sara Alami', email: 'contact@example.test', source: 'LinkedIn' }
  const nadia = { name: 'Nadia Tazi', email: 'contact@example.test', source: 'Site web' }
  const contacts = db.collection('contacts')
  await contacts.createIndex({ organizationId: 1, email: 1 }, { unique: true })
  const { insertedIds } = await contacts.insertMany([
    { ...sara, organizationId: 'entreprise-a' },
    { ...nadia, organizationId: 'entreprise-b' },
  ])

  await ensureContactIndexes(contacts)
  await ensureContactIndexes(contacts)

  assert.deepEqual((await listContacts(db, 'entreprise-a')).contacts, [{ ...sara, id: insertedIds[0].toHexString() }])
  assert.deepEqual((await listContacts(db, 'entreprise-b')).contacts, [{ ...nadia, id: insertedIds[1].toHexString() }])
  assert.deepEqual(await listContacts(db, 'inconnue'), { contacts: [], total: 0, page: 1, pageCount: 1 })
  await assert.rejects(listContacts(db, ''), /Une entreprise est requise/)
})
