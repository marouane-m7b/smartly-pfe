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
  const [visible, hidden] = await Promise.all([expected, excluded].map((name) =>
    request(`/contacts?${new URLSearchParams({ name })}`, { headers: { cookie } }),
  ))
  assert.equal(visible.status, 200)
  assert.equal(hidden.status, 200)
  assert.ok((await visible.text()).includes(`<td>${expected}</td>`), 'Le contact attendu doit être visible.')
  assert.ok(!(await hidden.text()).includes(`<td>${excluded}</td>`), 'Le contact exclu doit rester absent.')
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
    const expectedOrganizationId = cookie === cookieA ? 'entreprise-a' : 'entreprise-b'
    const response = await post('/contacts/create', { ...fields, expectedOrganizationId }, cookie)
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

test('la modification permet de corriger un contact et préserve celui d’une autre entreprise', async (t) => {
  const tag = randomUUID()
  const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5_000 })
  const contacts = client.db(process.env.MONGODB_DB).collection('contacts')
  const ids = []
  t.after(async () => {
    try {
      if (ids.length) await contacts.deleteMany({ _id: { $in: ids } })
    } finally {
      await client.close()
    }
  })

  const originalName = `Contact à modifier ${tag}`
  const updatedName = `Contact modifié ${tag}`
  const otherName = `Contact de B ${tag}`
  const originalEmail = `initial-${tag}@example.test`
  const usedEmail = `utilise-${tag}@example.test`
  const { insertedIds } = await contacts.insertMany([
    {
      organizationId: 'entreprise-a', name: originalName, email: originalEmail,
      phone: '0600000001', source: 'Événement ou salon', event: 'Salon test',
    },
    { organizationId: 'entreprise-b', name: otherName },
    { organizationId: 'entreprise-a', name: `Autre contact de A ${tag}`, email: usedEmail },
  ])
  ids.push(...Object.values(insertedIds))
  const [idA, idB] = ids
  const cookie = await login('salarie-a@example.test')
  t.after(() => post('/auth/logout', {}, cookie))

  const page = await request(`/contacts/${idA}/modifier`, { headers: { cookie } })
  assert.equal(page.status, 200)
  const html = await page.text()
  assert.ok(html.includes(`value="${originalName}"`), 'Le nom enregistré doit préremplir le formulaire.')
  assert.ok(html.includes(`value="${originalEmail}"`), 'L’e-mail enregistré doit préremplir le formulaire.')

  const forbiddenPage = await request(`/contacts/${idB}/modifier`, { headers: { cookie } })
  assert.equal(forbiddenPage.status, 404)
  assert.ok(!(await forbiddenPage.text()).includes(otherName))
  const forbiddenUpdate = await post(`/contacts/${idB}/update`, { name: updatedName }, cookie)
  assert.equal(forbiddenUpdate.status, 404)
  assert.equal((await contacts.findOne({ _id: idB })).name, otherName)

  const duplicate = await post(`/contacts/${idA}/update`, { name: updatedName, email: usedEmail }, cookie)
  assert.equal(duplicate.headers.get('location'), `/contacts/${idA}/modifier?erreur=duplicate`)
  assert.equal((await contacts.findOne({ _id: idA })).name, originalName)

  const updated = await post(`/contacts/${idA}/update`, { name: updatedName, source: 'Site web' }, cookie)
  assert.equal(updated.status, 303)
  assert.equal(updated.headers.get('location'), '/contacts')
  const { _id, ...saved } = await contacts.findOne({ _id: idA })
  assert.deepEqual(saved, { organizationId: 'entreprise-a', name: updatedName, source: 'Site web' })
  await assertContacts(cookie, updatedName, originalName)
})

test('la recherche combine les filtres et pagine uniquement dans l’entreprise active', async (t) => {
  const tag = randomUUID()
  const prefix = `Filtre [${tag}]`
  const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5_000 })
  const contacts = client.db(process.env.MONGODB_DB).collection('contacts')
  const ids = []
  t.after(async () => {
    try {
      if (ids.length) await contacts.deleteMany({ _id: { $in: ids } })
    } finally {
      await client.close()
    }
  })

  const fixtures = Array.from({ length: 12 }, (_, i) => ({
    organizationId: 'entreprise-a',
    name: `${prefix} ${String(i).padStart(2, '0')}`,
    email: `${tag}-${i}@example.test`,
    source: 'LinkedIn',
    createdAt: new Date(i === 0 ? '2026-12-29T00:00:00Z' : '2026-12-29T23:59:59Z'),
  }))
  const sample = fixtures[0]
  const exclusions = [
    { ...sample, organizationId: 'entreprise-b', name: `${prefix} autre entreprise` },
    { ...sample, name: `${prefix} autre source`, email: `${tag}-source@example.test`, source: 'Site web' },
    { ...sample, name: `${prefix} autre date`, email: `${tag}-date@example.test`, createdAt: new Date('2026-12-30T00:00:00Z') },
    { ...sample, name: `${prefix} autre adresse`, email: `${tag}@example.org` },
    { ...sample, name: `Autre nom ${tag}`, email: `${tag}-nom@example.test` },
  ]
  const { insertedIds } = await contacts.insertMany([...fixtures, ...exclusions])
  ids.push(...Object.values(insertedIds))
  const cookie = await login('salarie-a@example.test')
  t.after(() => post('/auth/logout', {}, cookie))

  const query = new URLSearchParams({
    name: prefix.toLowerCase(),
    email: '@EXAMPLE.TEST',
    source: 'LinkedIn',
    date: '2026-12-29',
    organizationId: 'entreprise-b',
  })
  const first = await request(`/contacts?${query}`, { headers: { cookie } })
  assert.equal(first.status, 200)
  const firstPage = await first.text()
  assert.ok(firstPage.includes('12 contacts'))
  assert.ok(firstPage.includes('Page 1 sur 2'))
  assert.ok(firstPage.includes(`<td>${fixtures[0].name}</td>`))
  assert.ok(firstPage.includes(`<td>${fixtures[9].name}</td>`))
  assert.ok(!firstPage.includes(`<td>${fixtures[10].name}</td>`))
  const next = firstPage.match(/href="([^"]+)">Suivante<\/a>/)?.[1]
  assert.ok(next, 'La page suivante doit être accessible depuis le lien.')

  const second = await request(next.replaceAll('&amp;', '&'), { headers: { cookie } })
  assert.equal(second.status, 200)
  const secondPage = await second.text()
  assert.ok(secondPage.includes('Page 2 sur 2'))
  assert.ok(secondPage.includes(`<td>${fixtures[10].name}</td>`))
  assert.ok(secondPage.includes(`<td>${fixtures[11].name}</td>`))
  assert.ok(!secondPage.includes(`<td>${fixtures[0].name}</td>`))
  for (const { name } of exclusions) {
    assert.ok(!firstPage.includes(`<td>${name}</td>`))
    assert.ok(!secondPage.includes(`<td>${name}</td>`))
  }
})

for (const csv of [false, true]) {
  test(`changement d’entreprise dans un autre onglet avant ${csv ? 'l’import' : 'la création'}`, async (t) => {
    const cookie = await login('comptable@example.test')
    t.after(() => post('/auth/logout', {}, cookie))
    const name = 'Onglet-' + randomUUID()
    const client = new MongoClient(process.env.MONGODB_URI)
    const contacts = client.db(process.env.MONGODB_DB).collection('contacts')
    t.after(async () => {
      try { await contacts.deleteMany({ name }) } finally { await client.close() }
    })
    const page = await request(csv ? '/contacts/importer' : '/contacts/nouveau', { headers: { cookie } })
    assert.equal(page.status, 200)
    const html = await page.text()
    const send = (expectedOrganizationId) => csv
      ? request('/contacts/importer/csv', {
          method: 'POST',
          headers: { origin: baseUrl.origin, cookie, 'Content-Type': 'text/csv',
            ...(expectedOrganizationId && { 'X-Expected-Organization': expectedOrganizationId }) },
          body: 'nom,email,telephone,source,evenement\n' + name + ',,,LinkedIn,',
        })
      : post('/contacts/create', { name, ...(expectedOrganizationId && { expectedOrganizationId }) }, cookie)
    assert.equal((await post('/auth/company', { organizationId: 'entreprise-b' }, cookie)).status, 303)
    const stale = await send('entreprise-a')
    assert.equal(stale.status, 409)
    assert.match(await stale.text(), /entreprise active a changé/)
    assert.equal((await send()).status, 409)
    assert.equal(await contacts.countDocuments({ name }), 0)
    assert.match(html, /name="expectedOrganizationId"[^>]*value="entreprise-a"/)
    assert.equal((await send('entreprise-b')).status, csv ? 200 : 303)
    assert.equal((await contacts.findOne({ name })).organizationId, 'entreprise-b')
  })
}
