import { MongoClient } from 'mongodb'

const { MONGODB_URI, MONGODB_DB } = process.env
if (!MONGODB_URI || !MONGODB_DB) {
  throw new Error('Renseignez MONGODB_URI et MONGODB_DB dans .env.local.')
}

const companies = [
  { id: 'entreprise-a', name: 'Entreprise A' },
  { id: 'entreprise-b', name: 'Entreprise B' },
]

const contacts = [
  { organizationId: 'entreprise-a', name: 'Sara Alami', email: 'sara@example.test', source: 'LinkedIn' },
  { organizationId: 'entreprise-b', name: 'Nadia Tazi', email: 'nadia@example.test', source: 'Site web' },
]

const client = new MongoClient(MONGODB_URI, { serverSelectionTimeoutMS: 5_000 })
try {
  const db = client.db(MONGODB_DB)
  const contactCollection = db.collection('contacts')
  await contactCollection.createIndex({ organizationId: 1, email: 1 }, { unique: true })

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
      { $setOnInsert: contact },
      { upsert: true },
    )
  }

  console.log('Deux entreprises et leurs contacts de démonstration sont disponibles.')
} finally {
  await client.close()
}
