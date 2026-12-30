import { expenseCategories, expenseErrors, type ExpenseFields } from '../../lib/expenses'

export function ExpenseForm({
  action,
  submitLabel,
  error,
  expense,
}: {
  action: string
  submitLabel: string
  error?: string
  expense?: ExpenseFields & { revision?: number }
}) {
  const message = error && Object.hasOwn(expenseErrors, error)
    ? expenseErrors[error as keyof typeof expenseErrors]
    : null

  return (
    <>
      {message && <p role="alert">{message}</p>}
      <form className="stacked-form" action={action} method="post">
        {expense && <input type="hidden" name="revision" value={expense.revision ?? 0} />}
        <label>
          Date
          <input name="date" type="date" defaultValue={expense?.date.toISOString().slice(0, 10)} required />
        </label>
        <label>
          Montant en dirhams
          <input
            name="amount"
            inputMode="decimal"
            maxLength={11}
            defaultValue={expense && (expense.amountInCents / 100).toFixed(2).replace('.', ',')}
            required
          />
        </label>
        <label>
          Catégorie
          <select name="category" defaultValue={expense?.category ?? ''} required>
            <option value="" disabled>Choisir une catégorie</option>
            {expenseCategories.map((category) => <option key={category} value={category}>{category}</option>)}
          </select>
        </label>
        <label>
          Description
          <textarea name="description" rows={3} maxLength={500} defaultValue={expense?.description} required />
        </label>
        <button type="submit">{submitLabel}</button>
      </form>
    </>
  )
}
