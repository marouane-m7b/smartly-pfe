import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { MongoClient } from 'mongodb'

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

test('la création respecte la session, le courriel facultatif et les règles de source', async (t) => {
  const tag = randomUUID()
  const names = ['société A', 'société B', 'sans e-mail 1', 'sans e-mail 2', 'invalide']
    .map((label) => `Test ${tag} ${label}`)
  const [nameA, nameB, noEmail1, noEmail2, invalidName] = names
  const email = `${tag}@example.test`
  const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5_000 })
  const contacts = client.db(process.env.MONGODB_DB).collection('contacts')
  t.after(async () => {
    try {
      await contacts.deleteMany({
        name: { $in: names },
        organizationId: { $in: ['entreprise-a', 'entreprise-b'] },
      })
    } finally {
      await client.close()
    }
  })

  const anonymous = await post('/contacts/create', { name: invalidName })
  assert.equal(anonymous.headers.get('location'), '/connexion')
  const cookieA = await login('salarie-a@example.test')
  t.after(() => post('/auth/logout', {}, cookieA))
  const cookieB = await login('salarie-b@example.test')
  t.after(() => post('/auth/logout', {}, cookieB))

  const form = await request('/contacts/nouveau', { headers: { cookie: cookieA } })
  assert.equal(form.status, 200)
  assert.match(await form.text(), /<h1>Nouveau contact<\/h1>/)
  const submit = async (fields, cookie = cookieA) => {
    const response = await post('/contacts/create', fields, cookie)
    assert.equal(response.status, 303)
    return response.headers.get('location')
  }

  assert.equal(await submit({}), '/contacts/nouveau?erreur=name')
  assert.equal(await submit({ name: invalidName, email: 'adresse-invalide' }), '/contacts/nouveau?erreur=email')
  assert.equal(await submit({ name: invalidName, source: 'Facebook' }), '/contacts/nouveau?erreur=source')
  assert.equal(await submit({ name: invalidName, source: 'Événement ou salon' }), '/contacts/nouveau?erreur=event')
  assert.equal(await submit({
    name: nameA, email, phone: '0600000001', source: 'Événement ou salon', event: 'Salon de test',
    organizationId: 'entreprise-b',
  }), '/contacts')
  assert.equal(
    await submit({ name: invalidName, email: email.toUpperCase() }),
    '/contacts/nouveau?erreur=duplicate',
  )
  assert.equal(await submit({ name: nameB, email }, cookieB), '/contacts')
  assert.equal(await submit({ name: noEmail1 }), '/contacts')
  assert.equal(await submit({ name: noEmail2 }), '/contacts')

  await assertContacts(cookieA, nameA, nameB)
  await assertContacts(cookieB, nameB, nameA)
  assert.equal(await contacts.countDocuments({ name: { $in: names } }), 4)
  const saved = await contacts.findOne({ name: nameA })
  assert.deepEqual(
    { organizationId: saved.organizationId, phone: saved.phone, event: saved.event },
    { organizationId: 'entreprise-a', phone: '0600000001', event: 'Salon de test' },
  )
})
