import { ObjectId, type Db } from 'mongodb'

export const expenseCategories = ['Transport', 'Repas', 'Hébergement', 'Fournitures', 'Autre'] as const

export const expenseErrors = {
  invalid: 'Vérifiez les données du formulaire.',
  date: 'Saisissez une date valide.',
  amount: 'Saisissez un montant positif en dirhams, avec au plus deux décimales.',
  category: 'Sélectionnez une catégorie.',
  description: 'Saisissez une description de 1 à 500 caractères.',
}

type ExpenseFields = {
  date: Date
  amountInCents: number
  category: typeof expenseCategories[number]
  description: string
}

type ExpenseOwner = {
  organizationId: string
  ownerId: string
}

type StoredExpense = ExpenseFields & ExpenseOwner & {
  status: 'brouillon' | 'soumise'
  createdAt: Date
  submittedAt?: Date
}

export function readExpenseForm(form: FormData): { fields: ExpenseFields } | { error: keyof typeof expenseErrors } {
  const values = ['date', 'amount', 'category', 'description'].map((field) => form.get(field))
  if (values.some((value) => typeof value !== 'string')) return { error: 'invalid' }

  const [dateText, amountText, categoryText, description] = values.map((value) =>
    typeof value === 'string' ? value.trim() : '',
  )

  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText)) return { error: 'date' }
  const date = new Date(dateText + 'T00:00:00Z')
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== dateText) return { error: 'date' }

  const amount = /^(\d{1,8})(?:[.,](\d{1,2}))?$/.exec(amountText)
  if (!amount) return { error: 'amount' }
  const [, dirhams, fraction = ''] = amount
  const amountInCents = Number(dirhams) * 100 + Number(fraction.padEnd(2, '0'))
  if (amountInCents === 0) return { error: 'amount' }

  const category = expenseCategories.find((choice) => choice === categoryText)
  if (!category) return { error: 'category' }
  if (!description || description.length > 500) return { error: 'description' }

  return { fields: { date, amountInCents, category, description } }
}

export async function createExpenseDraft(db: Db, owner: ExpenseOwner, fields: ExpenseFields) {
  await db.collection<StoredExpense>('expenses').insertOne({
    ...fields,
    ...owner,
    status: 'brouillon',
    createdAt: new Date(),
  })
}

export async function listOwnExpenses(db: Db, owner: ExpenseOwner) {
  return db.collection<StoredExpense>('expenses')
    .find({ organizationId: owner.organizationId, ownerId: owner.ownerId })
    .sort({ date: -1, _id: -1 })
    .toArray()
}

export async function submitExpense(db: Db, owner: ExpenseOwner, id: string) {
  if (!ObjectId.isValid(id)) return 'missing'

  const collection = db.collection<StoredExpense>('expenses')
  const scope = { _id: new ObjectId(id), organizationId: owner.organizationId, ownerId: owner.ownerId }
  const result = await collection.updateOne(
    { ...scope, status: 'brouillon' },
    { $set: { status: 'soumise', submittedAt: new Date() } },
  )
  if (result.modifiedCount === 1) return 'submitted'

  const existing = await collection.findOne(scope, { projection: { _id: 1 } })
  return existing ? 'invalidStatus' : 'missing'
}

export async function listSubmittedExpenses(db: Db, organizationId: string) {
  return db.collection<StoredExpense>('expenses')
    .find({ organizationId, status: 'soumise' })
    .sort({ submittedAt: 1, _id: 1 })
    .toArray()
}
