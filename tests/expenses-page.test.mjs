import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { MongoClient } from 'mongodb'

const baseUrl = new URL(process.env.SMARTLY_TEST_URL ?? 'http://127.0.0.1:3210')
const createPath = '/notes-de-frais/create'
const employeeA = 'salarie-a@example.test'
const employeeB = 'salarie-b@example.test'

function request(path, options = {}) {
  return fetch(new URL(path, baseUrl), {
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
    ...options,
  })
}

function post(path, fields, cookie = '') {
  return request(path, {
    method: 'POST',
    headers: { origin: baseUrl.origin, cookie },
    body: new URLSearchParams(fields),
  })
}

async function login(t, email) {
  assert.ok(process.env.DEMO_PASSWORD, 'Renseignez DEMO_PASSWORD dans .env.local avant le test.')
  const response = await post('/auth/login', { email, password: process.env.DEMO_PASSWORD })
  assert.equal(response.headers.get('location'), '/contacts')
  const cookie = response.headers.get('set-cookie')?.split(';', 1)[0]
  assert.ok(cookie, 'La connexion doit créer une session.')
  t.after(() => post('/auth/logout', {}, cookie))
  return cookie
}

const draft = { date: '2026-12-30', amount: '0,29', category: 'Transport', description: 'Trajet de test' }

test('la navigation du salarié relie les contacts aux notes de frais', async (t) => {
  const cookie = await login(t, employeeA)
  for (const [path, currentSection] of [
    ['/contacts', '/contacts'],
    ['/notes-de-frais', '/notes-de-frais'],
    ['/notes-de-frais/nouvelle', '/notes-de-frais'],
  ]) {
    const response = await request(path, { headers: { cookie } })
    assert.equal(response.status, 200)
    const nav = (await response.text()).match(/<nav[^>]*aria-label="Navigation principale"[^>]*>(.*?)<\/nav>/s)?.[1]
    assert.ok(nav, 'La page doit contenir la navigation principale.')
    assert.ok(nav.includes('href="/contacts"'))
    assert.ok(nav.includes('href="/notes-de-frais"'))
    assert.ok(nav.includes('action="/auth/logout"'))
    const current = nav.match(/<a[^>]*aria-current="location"[^>]*>/)?.[0]
    assert.ok(current?.includes(`href="${currentSection}"`))
  }
})

test('la création de notes exige une session de salarié et valide le brouillon', async (t) => {
  const anonymous = await post(createPath, draft)
  assert.equal(anonymous.headers.get('location'), '/connexion')

  for (const email of ['dirigeant-a@example.test', 'comptable@example.test']) {
    const cookie = await login(t, email)
    const page = await request('/contacts', { headers: { cookie } })
    assert.ok(!(await page.text()).includes('href="/notes-de-frais"'))
    assert.equal((await post(createPath, draft, cookie)).status, 403)
  }

  const cookie = await login(t, employeeA)
  const form = await request('/notes-de-frais/nouvelle', { headers: { cookie } })
  assert.equal(form.status, 200)
  assert.match(await form.text(), /Enregistrer le brouillon/)

  for (const [field, value] of [
    ['date', '2026-02-30'],
    ['amount', '0'],
    ['amount', '12,345'],
    ['category', 'Hors liste'],
    ['description', '  '],
  ]) {
    const invalid = await post(createPath, { ...draft, [field]: value }, cookie)
    assert.equal(invalid.status, 303)
    assert.equal(invalid.headers.get('location'), `/notes-de-frais/nouvelle?erreur=${field}`)
  }
})

test('un salarié voit uniquement ses brouillons et le montant est enregistré en centimes', async (t) => {
  const tag = randomUUID()
  const colleague = `collegue-${tag}@example.test`
  const descriptionA = `Trajet A ${tag}`
  const descriptionColleague = `Trajet collègue ${tag}`
  const descriptionB = `Trajet B ${tag}`
  const descriptions = [descriptionA, descriptionColleague, descriptionB]
  const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5_000 })
  const db = client.db(process.env.MONGODB_DB)
  const users = db.collection('users')
  const expenses = db.collection('expenses')
  t.after(async () => {
    try {
      await expenses.deleteMany({ description: { $in: descriptions } })
      await users.deleteOne({ _id: colleague })
    } finally {
      await client.close()
    }
  })

  const seededUser = await users.findOne({ _id: employeeA })
  assert.ok(seededUser, 'Initialisez les comptes de démonstration avant les tests.')
  await users.insertOne({ ...seededUser, _id: colleague })

  const cookieA = await login(t, employeeA)
  const cookieColleague = await login(t, colleague)
  const cookieB = await login(t, employeeB)

  for (const [cookie, description] of [
    [cookieA, descriptionA],
    [cookieColleague, descriptionColleague],
    [cookieB, descriptionB],
  ]) {
    const created = await post(createPath, {
      ...draft, description, status: 'approuvee', organizationId: 'entreprise-b', ownerId: employeeB,
    }, cookie)
    assert.equal(created.status, 303)
    assert.equal(created.headers.get('location'), '/notes-de-frais')
  }

  for (const [cookie, ownDescription] of [
    [cookieA, descriptionA],
    [cookieColleague, descriptionColleague],
    [cookieB, descriptionB],
  ]) {
    const response = await request('/notes-de-frais', { headers: { cookie } })
    assert.equal(response.status, 200)
    const html = await response.text()
    assert.ok(html.includes(`<td>${ownDescription}</td>`))
    assert.ok(html.includes('<td>Brouillon</td>'))
    assert.match(html, /0,29\s+MAD/)
    assert.ok(descriptions.filter((description) => description !== ownDescription)
      .every((description) => !html.includes(description)))
  }

  const saved = await expenses.findOne({ description: descriptionA })
  assert.equal(saved.organizationId, 'entreprise-a')
  assert.equal(saved.ownerId, employeeA)
  assert.equal(saved.status, 'brouillon')
  assert.equal(saved.amountInCents, 29)
})
