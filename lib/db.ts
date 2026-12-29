import 'server-only'
import { MongoClient } from 'mongodb'

let client: MongoClient | undefined

export function getDb() {
  const { MONGODB_URI, MONGODB_DB } = process.env
  if (!MONGODB_URI || !MONGODB_DB) {
    throw new Error('Renseignez MONGODB_URI et MONGODB_DB.')
  }

  client ??= new MongoClient(MONGODB_URI, { serverSelectionTimeoutMS: 5_000 })
  return client.db(MONGODB_DB)
}
