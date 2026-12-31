/** @param {import('mongodb').Db} db */
export async function ensureExpenseReportingIndexes(db) {
  await db.collection('expenses').createIndexes([
    {
      name: 'expense_list_by_company_status_category_date',
      key: { organizationId: 1, status: 1, category: 1, date: -1, _id: -1 },
    },
    {
      name: 'expense_totals_by_company_status',
      key: { organizationId: 1, status: 1, date: 1, category: 1, amountInCents: 1 },
    },
  ])
}
