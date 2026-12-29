import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { MongoClient } from 'mongodb'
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
  await db.collection('contacts').insertMany([
    { ...sara, organizationId: 'entreprise-a' },
    { ...nadia, organizationId: 'entreprise-b' },
  ])

  assert.deepEqual(await listContacts(db, 'entreprise-a'), [sara])
  assert.deepEqual(await listContacts(db, 'entreprise-b'), [nadia])
  assert.deepEqual(await listContacts(db, 'inconnue'), [])
  await assert.rejects(listContacts(db, ''), /Une entreprise est requise/)
})
