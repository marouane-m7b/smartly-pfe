import { ObjectId, type Db } from 'mongodb'
import { reserveExpenseReference } from './expense-references.mjs'

export const expenseCategories = ['Transport', 'Repas', 'Hébergement', 'Fournitures', 'Autre'] as const

export const expenseErrors = {
  invalid: 'Vérifiez les données du formulaire.',
  date: 'Saisissez une date valide.',
  amount: 'Saisissez un montant positif en dirhams, avec au plus deux décimales.',
  category: 'Sélectionnez une catégorie.',
  description: 'Saisissez une description de 1 à 500 caractères.',
  conflict: 'La note a changé. Vérifiez les informations affichées avant de réessayer.',
}

export const expenseStatuses = {
  brouillon: 'Brouillon',
  soumise: 'Soumise',
  approuvee: 'Approuvée',
  refusee: 'Refusée',
  comptabilisee: 'Comptabilisée',
}

export type ExpenseFields = {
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
  status: keyof typeof expenseStatuses
  createdAt: Date
  reference?: string
  submittedAt?: Date
  revision?: number
  reviewedAt?: Date
  refusalReason?: string
  accountedAt?: Date
  accountedBy?: string
}

const amountFormat = new Intl.NumberFormat('fr-MA', { style: 'currency', currency: 'MAD', currencyDisplay: 'code' })
const dateFormat = new Intl.DateTimeFormat('fr-MA', { dateStyle: 'short', timeZone: 'UTC' })

export function formatExpenseAmount(amountInCents: number) {
  return amountFormat.format(amountInCents / 100)
}

export function formatExpenseDate(date: Date) {
  return dateFormat.format(date)
}

export function isExpenseEditable(status: StoredExpense['status']) {
  return status === 'brouillon' || status === 'soumise' || status === 'refusee'
}

export function readExpenseRevision(form: FormData) {
  const value = form.get('revision')
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null

  const revision = Number(value)
  return Number.isSafeInteger(revision) ? revision : null
}

function revisionFilter(revision: number) {
  return revision === 0 ? { $in: [0, null] } : revision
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
  const reference = await reserveExpenseReference(db, owner.organizationId)
  await db.collection<StoredExpense>('expenses').insertOne({
    ...fields,
    ...owner,
    reference,
    status: 'brouillon',
    createdAt: new Date(),
    revision: 0,
  })
}

export async function listOwnExpenses(db: Db, owner: ExpenseOwner) {
  return db.collection<StoredExpense>('expenses')
    .find({ organizationId: owner.organizationId, ownerId: owner.ownerId })
    .sort({ date: -1, _id: -1 })
    .toArray()
}

export async function getOwnExpense(db: Db, owner: ExpenseOwner, id: string) {
  if (!ObjectId.isValid(id)) return null
  return db.collection<StoredExpense>('expenses').findOne({
    _id: new ObjectId(id), organizationId: owner.organizationId, ownerId: owner.ownerId,
  })
}

export async function editExpense(db: Db, owner: ExpenseOwner, id: string, revision: number, fields: ExpenseFields) {
  const expense = await getOwnExpense(db, owner, id)
  if (!expense) return 'missing'
  if (!isExpenseEditable(expense.status) || (expense.revision ?? 0) !== revision) return 'conflict'

  const correctedRefusal = expense.status === 'refusee'
  const result = await db.collection<StoredExpense>('expenses').updateOne(
    {
      _id: expense._id,
      organizationId: owner.organizationId,
      ownerId: owner.ownerId,
      status: expense.status,
      revision: revisionFilter(revision),
    },
    {
      $set: { ...fields, status: correctedRefusal ? 'brouillon' : expense.status },
      $inc: { revision: 1 },
      ...(correctedRefusal && { $unset: { reviewedAt: '', refusalReason: '', submittedAt: '' } }),
    },
  )
  return result.modifiedCount === 1 ? 'updated' : 'conflict'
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

export async function listOrganizationExpenses(
  db: Db,
  organizationId: string,
  status: 'soumise' | 'approuvee',
) {
  const sortField = status === 'soumise' ? 'submittedAt' : 'reviewedAt'
  return db.collection<StoredExpense>('expenses')
    .find({ organizationId, status })
    .sort({ [sortField]: 1, _id: 1 })
    .toArray()
}

export async function getExpenseForReview(db: Db, organizationId: string, id: string) {
  if (!ObjectId.isValid(id)) return null
  return db.collection<StoredExpense>('expenses').findOne({
    _id: new ObjectId(id), organizationId, status: { $in: ['soumise', 'approuvee', 'refusee', 'comptabilisee'] },
  })
}

type ExpenseDecision = { status: 'approuvee' } | { status: 'refusee'; refusalReason: string }

export async function reviewExpense(
  db: Db,
  organizationId: string,
  id: string,
  revision: number,
  decision: ExpenseDecision,
) {
  if (!ObjectId.isValid(id)) return 'missing'

  const collection = db.collection<StoredExpense>('expenses')
  const result = await collection.updateOne(
    { _id: new ObjectId(id), organizationId, status: 'soumise', revision: revisionFilter(revision) },
    { $set: { ...decision, reviewedAt: new Date() } },
  )
  if (result.modifiedCount === 1) return 'reviewed'

  const expense = await getExpenseForReview(db, organizationId, id)
  return expense ? 'conflict' : 'missing'
}

export async function accountExpense(db: Db, organizationId: string, accountantId: string, id: string) {
  if (!ObjectId.isValid(id)) return 'missing'

  const collection = db.collection<StoredExpense>('expenses')
  const scope = { _id: new ObjectId(id), organizationId }
  const result = await collection.updateOne(
    { ...scope, status: 'approuvee' },
    { $set: { status: 'comptabilisee', accountedAt: new Date(), accountedBy: accountantId } },
  )
  if (result.modifiedCount === 1) return 'accounted'

  const accounted = await collection.findOne({ ...scope, status: 'comptabilisee' }, { projection: { _id: 1 } })
  return accounted ? 'alreadyAccounted' : 'missing'
}
