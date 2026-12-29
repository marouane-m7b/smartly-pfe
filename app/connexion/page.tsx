export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ erreur?: string }>
}) {
  const { erreur } = await searchParams

  return (
    <main>
      <h1>Connexion</h1>
      {erreur === 'identifiants' && <p role="alert">Adresse e-mail ou mot de passe incorrect.</p>}
      <form className="stacked-form" action="/auth/login" method="post">
        <label>
          Adresse e-mail
          <input name="email" type="email" autoComplete="username" maxLength={254} required />
        </label>
        <label>
          Mot de passe
          <input name="password" type="password" autoComplete="current-password" maxLength={256} required />
        </label>
        <button type="submit">Se connecter</button>
      </form>
    </main>
  )
}
