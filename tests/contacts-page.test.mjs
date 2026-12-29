import assert from 'node:assert/strict'
import test from 'node:test'

const baseUrl = new URL(process.env.SMARTLY_TEST_URL ?? 'http://127.0.0.1:3210')
const password = process.env.DEMO_PASSWORD

function request(path, options = {}) {
  return fetch(new URL(path, baseUrl), {
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
    ...options,
  })
}

function post(path, fields = {}, cookie = '') {
  return request(path, {
    method: 'POST',
    headers: { origin: baseUrl.origin, cookie },
    body: new URLSearchParams(fields),
  })
}

async function login(email) {
  assert.ok(password, 'Renseignez DEMO_PASSWORD dans .env.local avant le test.')
  const response = await post('/auth/login', { email, password })
  assert.equal(response.status, 303)
  assert.equal(response.headers.get('location'), '/contacts')
  const setCookie = response.headers.get('set-cookie')
  assert.ok(setCookie?.includes('HttpOnly'), 'Le cookie doit être HttpOnly.')
  assert.ok(/SameSite=Lax/i.test(setCookie), 'Le cookie doit être SameSite=Lax.')
  return setCookie.split(';', 1)[0]
}

async function assertContacts(cookie, expected, excluded) {
  const response = await request('/contacts', { headers: { cookie } })
  assert.equal(response.status, 200)
  const body = await response.text()
  assert.ok(body.includes(`<td>${expected}</td>`), 'Le contact de l’entreprise active doit être visible.')
  assert.ok(!body.includes(excluded), 'Le contact de l’autre entreprise doit rester absent.')
}

test('la page des contacts redirige un visiteur vers la connexion', async () => {
  const response = await request('/contacts')
  assert.equal(response.status, 307)
  assert.equal(response.headers.get('location'), '/connexion')
})

test('un mot de passe incorrect ne crée aucune session', async () => {
  const response = await post('/auth/login', {
    email: 'salarie-a@example.test',
    password: `${password ?? ''}-incorrect`,
  })
  assert.equal(response.status, 303)
  assert.equal(response.headers.get('location'), '/connexion?erreur=identifiants')
  assert.equal(response.headers.get('set-cookie'), null)
})

test('un formulaire provenant d’un autre site est refusé', async () => {
  const response = await request('/auth/login', {
    method: 'POST',
    headers: { origin: 'https://example.test' },
    body: new URLSearchParams(),
  })
  assert.equal(response.status, 403)
})

test('deux salariés voient chacun les contacts de leur propre entreprise', async () => {
  const cookieA = await login('salarie-a@example.test')
  const cookieB = await login('salarie-b@example.test')
  try {
    await assertContacts(cookieA, 'Sara Alami', 'Nadia Tazi')
    await assertContacts(cookieB, 'Nadia Tazi', 'Sara Alami')
    const change = await post('/auth/company', { organizationId: 'entreprise-b' }, cookieA)
    assert.equal(change.status, 403)
    await assertContacts(cookieA, 'Sara Alami', 'Nadia Tazi')
  } finally {
    await post('/auth/logout', {}, cookieA)
    await post('/auth/logout', {}, cookieB)
  }
  const response = await request('/contacts', { headers: { cookie: cookieA } })
  assert.equal(response.status, 307)
})

test('le comptable peut changer d’entreprise dans la même session', async () => {
  const cookie = await login('comptable@example.test')
  try {
    await assertContacts(cookie, 'Sara Alami', 'Nadia Tazi')
    const change = await post('/auth/company', { organizationId: 'entreprise-b' }, cookie)
    assert.equal(change.status, 303)
    await assertContacts(cookie, 'Nadia Tazi', 'Sara Alami')
  } finally {
    await post('/auth/logout', {}, cookie)
  }
})
