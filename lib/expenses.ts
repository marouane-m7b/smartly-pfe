import { ObjectId, type Db, type Filter } from 'mongodb'
import { reserveExpenseReference } from './expense-references.mjs'
import type { Role } from './session'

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

type ExpenseStatus = keyof typeof expenseStatuses
type ExpenseCategory = typeof expenseCategories[number]

export type ExpenseFields = {
  date: Date
  amountInCents: number
  category: ExpenseCategory
  description: string
}

type ExpenseOwner = {
  organizationId: string
  ownerId: string
}

type StoredExpense = ExpenseFields & ExpenseOwner & {
  status: ExpenseStatus
  createdAt: Date
  reference?: string
  submittedAt?: Date
  revision?: number
  reviewedAt?: Date
  refusalReason?: string
  accountedAt?: Date
  accountedBy?: string
}

const expenseFiltersByRole: Record<Role, readonly ExpenseStatus[]> = {
  salarie: ['brouillon', 'soumise', 'approuvee', 'refusee', 'comptabilisee'],
  dirigeant: ['soumise', 'approuvee', 'refusee', 'comptabilisee'],
  comptable: ['approuvee', 'comptabilisee'],
}

const amountFormat = new Intl.NumberFormat('fr-MA', { style: 'currency', currency: 'MAD', currencyDisplay: 'code' })
const dateFormat = new Intl.DateTimeFormat('fr-MA', { dateStyle: 'short', timeZone: 'UTC' })
const monthFormat = new Intl.DateTimeFormat('fr-MA', { month: 'long', year: 'numeric', timeZone: 'UTC' })

export function formatExpenseAmount(amountInCents: number | bigint) {
  if (typeof amountInCents === 'number') return amountFormat.format(amountInCents / 100)

  const centsPerDirham = BigInt(100)
  const fraction = String(amountInCents % centsPerDirham).padStart(2, '0')
  return amountFormat.formatToParts(amountInCents / centsPerDirham)
    .map((part) => part.type === 'fraction' ? fraction : part.value)
    .join('')
}

export function formatExpenseDate(date: Date) {
  return dateFormat.format(date)
}

export function formatExpenseMonth(month: string) {
  return monthFormat.format(new Date(month + '-01T00:00:00Z'))
}

function parseExpenseDate(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null
}

type ExpenseSearch = {
  statuses: readonly ExpenseStatus[]
  defaultStatus: ExpenseStatus | ''
  status: ExpenseStatus | ''
  category: ExpenseCategory | ''
  from: string
  to: string
  invalidRange: boolean
  page: number
}

export function readExpenseSearch(params: Record<string, string | string[] | undefined>, role: Role): ExpenseSearch {
  const statuses = expenseFiltersByRole[role]
  const defaultStatus = role === 'salarie' ? '' : statuses[0]
  const status = statuses.find((choice) => choice === params.status) ?? defaultStatus
  const category = expenseCategories.find((choice) => choice === params.category) ?? ''
  const from = parseExpenseDate(params.from)?.toISOString().slice(0, 10) ?? ''
  const to = parseExpenseDate(params.to)?.toISOString().slice(0, 10) ?? ''
  const page = typeof params.page === 'string' && /^\d+$/.test(params.page) ? Number(params.page) : 1

  return {
    statuses, defaultStatus, status, category, from, to,
    invalidRange: Boolean(from && to && from > to),
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
  }
}

type ExpenseScope = ExpenseOwner & { role: Role }
export const expensePageSize = 20

export function expenseListFilter(scope: ExpenseScope, search: ExpenseSearch) {
  const filter: Filter<StoredExpense> = { organizationId: scope.organizationId }
  if (scope.role === 'salarie') filter.ownerId = scope.ownerId
  const allowedStatuses = expenseFiltersByRole[scope.role]
  if (search.status && allowedStatuses.includes(search.status)) filter.status = search.status
  else if (scope.role !== 'salarie') filter.status = { $in: allowedStatuses }
  if (search.category) filter.category = search.category

  const start = parseExpenseDate(search.from)
  const end = parseExpenseDate(search.to)
  if (end) end.setUTCDate(end.getUTCDate() + 1)
  if (start || end) filter.date = { ...(start && { $gte: start }), ...(end && { $lt: end }) }
  return filter
}

export function expenseListSort(scope: ExpenseScope, search: ExpenseSearch) {
  const sortField = scope.role === 'dirigeant' && search.status === 'soumise'
    ? 'submittedAt'
    : scope.role === 'comptable' && search.status === 'approuvee' ? 'reviewedAt' : 'date'
  const order: -1 | 1 = sortField === 'date' ? -1 : 1
  return { [sortField]: order, _id: order }
}

export async function listExpenses(db: Db, scope: ExpenseScope, search: ExpenseSearch) {
  if (search.invalidRange) return { expenses: [], total: 0, page: 1, pageCount: 1 }

  const filter = expenseListFilter(scope, search)
  const collection = db.collection<StoredExpense>('expenses')
  const total = await collection.countDocuments(filter)
  const pageCount = Math.max(1, Math.ceil(total / expensePageSize))
  const page = Math.min(search.page, pageCount)
  const expenses = await collection.find(filter)
    .sort(expenseListSort(scope, search))
    .skip((page - 1) * expensePageSize)
    .limit(expensePageSize)
    .toArray()

  return { expenses, total, page, pageCount }
}

export function approvedExpenseTotalsPipeline(organizationId: string) {
  return [
    { $match: { organizationId, status: { $in: ['approuvee', 'comptabilisee'] } } },
    {
      $group: {
        _id: { month: { $dateTrunc: { date: '$date', unit: 'month', timezone: 'UTC' } }, category: '$category' },
        totalInCents: { $sum: { $toLong: '$amountInCents' } },
      },
    },
  ]
}

export async function approvedExpenseTotals(db: Db, organizationId: string) {
  const totals = await db.collection<StoredExpense>('expenses').aggregate<{
    _id: { month: Date; category: ExpenseCategory }
    totalInCents: bigint
  }>(approvedExpenseTotalsPipeline(organizationId), { useBigInt64: true }).toArray()
  const byMonth = new Map<string, bigint>()
  const byCategory = new Map<ExpenseCategory, bigint>()
  const zero = BigInt(0)
  for (const { _id, totalInCents } of totals) {
    const month = _id.month.toISOString().slice(0, 7)
    byMonth.set(month, (byMonth.get(month) ?? zero) + totalInCents)
    byCategory.set(_id.category, (byCategory.get(_id.category) ?? zero) + totalInCents)
  }
  return {
    byMonth: [...byMonth].sort(([a], [b]) => b.localeCompare(a)),
    byCategory: expenseCategories.flatMap((category) => {
      const total = byCategory.get(category)
      return total === undefined ? [] : [{ category, total }]
    }),
  }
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

  const date = parseExpenseDate(dateText)
  if (!date) return { error: 'date' }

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
