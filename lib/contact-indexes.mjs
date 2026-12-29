import { MongoServerError } from 'mongodb'

export async function ensureContactIndexes(contacts) {
  await contacts.createIndex(
    { organizationId: 1, email: 1 },
    {
      name: 'unique_contact_email_per_organization',
      unique: true,
      partialFilterExpression: { email: { $type: 'string' } },
    },
  )

  try {
    await contacts.dropIndex('organizationId_1_email_1')
  } catch (error) {
    if (!(error instanceof MongoServerError) || error.code !== 27) throw error
  }
}
