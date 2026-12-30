import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { MongoClient } from 'mongodb'
import { prepareExpenseReferences, reserveExpenseReference } from '../lib/expense-references.mjs'

test('la migration attribue les références manquantes une seule fois', async (t) => {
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

  const expenses = db.collection('expenses')
  await expenses.insertMany([
    { organizationId: 'entreprise-a', description: 'Première note', amountInCents: 1000 },
    { organizationId: 'entreprise-a', description: 'Deuxième note', amountInCents: 2000 },
    { organizationId: 'entreprise-b', description: 'Note indépendante', amountInCents: 3000 },
  ])
  await prepareExpenseReferences(db)
  await prepareExpenseReferences(db)

  const notes = await expenses.find().sort({ _id: 1 }).toArray()
  assert.deepEqual(notes.map(({ reference }) => reference), ['NDF-0001', 'NDF-0002', 'NDF-0001'])
  assert.deepEqual(notes.map(({ amountInCents }) => amountInCents), [1000, 2000, 3000])
  assert.equal(await reserveExpenseReference(db, 'entreprise-a'), 'NDF-0003')
  assert.equal(await reserveExpenseReference(db, 'entreprise-b'), 'NDF-0002')
})
