export function OrganizationSwitcher({
  organizations,
  activeId,
  returnTo,
}: {
  organizations: { _id: string; name: string }[]
  activeId: string
  returnTo?: '/notes-de-frais' | '/notes-de-frais/tableau-de-bord'
}) {
  if (organizations.length < 2) return null

  return (
    <form action="/auth/company" method="post">
      {returnTo && <input type="hidden" name="returnTo" value={returnTo} />}
      <label>
        Entreprise
        {' '}
        <select name="organizationId" defaultValue={activeId}>
          {organizations.map(({ _id, name }) => <option key={_id} value={_id}>{name}</option>)}
        </select>
      </label>
      {' '}
      <button type="submit">Changer</button>
    </form>
  )
}
