import { MongoServerError } from 'mongodb'

/** @param {import('mongodb').Db} db */
export async function reserveExpenseReference(db, organizationId) {
  const counters = db.collection('expenseCounters')
  const filter = { _id: organizationId }
  const increment = { $inc: { lastNumber: 1 } }
  const options = { returnDocument: 'after' }

  let counter
  try {
    counter = await counters.findOneAndUpdate(filter, increment, { ...options, upsert: true })
  } catch (error) {
    if (!(error instanceof MongoServerError) || error.code !== 11000) throw error
    counter = await counters.findOneAndUpdate(filter, increment, options)
  }

  if (!Number.isSafeInteger(counter?.lastNumber) || counter.lastNumber < 1) {
    throw new Error('Impossible de réserver une référence de note de frais.')
  }
  return `NDF-${String(counter.lastNumber).padStart(4, '0')}`
}

/** @param {import('mongodb').Db} db */
export async function prepareExpenseReferences(db) {
  const expenses = db.collection('expenses')
  await expenses.createIndex(
    { organizationId: 1, reference: 1 },
    {
      name: 'unique_expense_reference_per_organization',
      unique: true,
      partialFilterExpression: { reference: { $type: 'string' } },
    },
  )

  const missingReference = { $exists: false }
  const legacyExpenses = expenses.find(
    { reference: missingReference },
    { projection: { organizationId: 1 } },
  ).sort({ _id: 1 })

  for await (const { _id, organizationId } of legacyExpenses) {
    const reference = await reserveExpenseReference(db, organizationId)
    await expenses.updateOne(
      { _id, organizationId, reference: missingReference },
      { $set: { reference } },
    )
  }
}
