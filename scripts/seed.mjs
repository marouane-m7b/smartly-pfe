import { MongoClient } from 'mongodb'
import { ensureContactIndexes } from '../lib/contact-indexes.mjs'
import { prepareExpenseReferences } from '../lib/expense-references.mjs'
import { ensureExpenseReportingIndexes } from '../lib/expense-reporting-indexes.mjs'
import { hashPassword } from '../lib/passwords.mjs'

const { MONGODB_URI, MONGODB_DB, DEMO_PASSWORD } = process.env
if (!MONGODB_URI || !MONGODB_DB) {
  throw new Error('Renseignez MONGODB_URI et MONGODB_DB dans .env.local.')
}
if (!DEMO_PASSWORD || DEMO_PASSWORD.length < 12 || DEMO_PASSWORD.length > 256) {
  throw new Error('Renseignez DEMO_PASSWORD (12 à 256 caractères) dans .env.local.')
}

const companies = [
  { id: 'entreprise-a', name: 'Entreprise A' },
  { id: 'entreprise-b', name: 'Entreprise B' },
]

const contacts = [
  { organizationId: 'entreprise-a', name: 'Sara Alami', email: 'sara@example.test', source: 'LinkedIn' },
  { organizationId: 'entreprise-b', name: 'Nadia Tazi', email: 'nadia@example.test', source: 'Site web' },
]

const users = [
  { email: 'dirigeant-a@example.test', memberships: [{ organizationId: 'entreprise-a', role: 'dirigeant' }] },
  { email: 'salarie-a@example.test', memberships: [{ organizationId: 'entreprise-a', role: 'salarie' }] },
  { email: 'dirigeant-b@example.test', memberships: [{ organizationId: 'entreprise-b', role: 'dirigeant' }] },
  { email: 'salarie-b@example.test', memberships: [{ organizationId: 'entreprise-b', role: 'salarie' }] },
  {
    email: 'comptable@example.test',
    memberships: companies.map(({ id }) => ({ organizationId: id, role: 'comptable' })),
  },
]

const client = new MongoClient(MONGODB_URI, { serverSelectionTimeoutMS: 5_000 })
try {
  const db = client.db(MONGODB_DB)
  const contactCollection = db.collection('contacts')
  await ensureContactIndexes(contactCollection)
  await prepareExpenseReferences(db)
  await ensureExpenseReportingIndexes(db)
  await db.collection('sessions').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })

  for (const { id, name } of companies) {
    await db.collection('organizations').updateOne(
      { _id: id },
      { $setOnInsert: { name } },
      { upsert: true },
    )
  }

  for (const contact of contacts) {
    const { organizationId, email } = contact
    await contactCollection.updateOne(
      { organizationId, email },
      { $setOnInsert: { ...contact, createdAt: new Date() } },
      { upsert: true },
    )
  }

  await contactCollection.updateMany(
    { createdAt: { $exists: false }, _id: { $type: 'objectId' } },
    [{ $set: { createdAt: { $toDate: '$_id' } } }],
  )

  for (const { email, memberships } of users) {
    await db.collection('users').updateOne(
      { _id: email },
      { $set: { memberships, passwordHash: await hashPassword(DEMO_PASSWORD) } },
      { upsert: true },
    )
  }

  console.log('Deux entreprises, deux contacts et cinq comptes de démonstration sont disponibles.')
} finally {
  await client.close()
}
