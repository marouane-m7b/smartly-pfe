import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { MongoClient } from 'mongodb'

const baseUrl = new URL(process.env.SMARTLY_TEST_URL ?? 'http://127.0.0.1:3210')
const importPath = '/contacts/importer/csv'
const sample = await readFile(new URL('./fixtures/contacts-imparfaits.csv', import.meta.url))

function request(path, options = {}) {
  return fetch(new URL(path, baseUrl), {
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
    ...options,
  })
}

function upload(body, cookie = '', organizationId = '', path = importPath) {
  return request(path, {
    method: 'POST',
    headers: { origin: baseUrl.origin, cookie, 'X-Expected-Organization': organizationId, 'Content-Type': 'text/csv; charset=utf-8' },
    body,
  })
}

async function fixture(t) {
  const tag = randomUUID()
  const organizationIds = [`csv-a-${tag}`, `csv-b-${tag}`]
  const emails = organizationIds.map((id) => `${id}@example.test`)
  const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 })
  const db = client.db(process.env.MONGODB_DB)
  const contacts = db.collection('contacts')
  const users = db.collection('users')
  t.after(async () => {
    try {
      await contacts.deleteMany({ organizationId: { $in: organizationIds } })
      await users.deleteMany({ _id: { $in: emails } })
    } finally {
      await client.close()
    }
  })

  const demoUser = await users.findOne({ _id: 'salarie-a@example.test' })
  assert.ok(demoUser, 'Initialisez les comptes de démonstration avant les tests.')
  await users.insertMany(emails.map((_id, index) => ({
    _id,
    passwordHash: demoUser.passwordHash,
    memberships: [{ organizationId: organizationIds[index], role: 'salarie' }],
  })))

  const cookies = []
  for (const email of emails) {
    const login = await request('/auth/login', {
      method: 'POST',
      headers: { origin: baseUrl.origin },
      body: new URLSearchParams({ email, password: process.env.DEMO_PASSWORD }),
    })
    assert.equal(login.headers.get('location'), '/contacts')
    const cookie = login.headers.get('set-cookie')?.split(';', 1)[0]
    assert.ok(cookie)
    cookies.push(cookie)
    t.after(() => request('/auth/logout', { method: 'POST', headers: { origin: baseUrl.origin, cookie } }))
  }
  return { contacts, organizationIds, cookies }
}

test('le CSV du sujet produit un bilan par ligne et peut être réimporté sans toucher aux contacts', async (t) => {
  const { contacts, organizationIds: [companyA, companyB], cookies: [cookieA, cookieB] } = await fixture(t)
  const noSession = await upload(sample)
  assert.equal(noSession.status, 401)
  const page = await request('/contacts/importer', { headers: { cookie: cookieA } })
  assert.equal(page.status, 200)
  assert.match(await page.text(), /<h1>Importer des contacts<\/h1>/)

  const first = await upload(sample, cookieA, companyA, `${importPath}?organizationId=${companyB}`)
  assert.equal(first.status, 200)
  const report = await first.json()
  assert.deepEqual(report.counts, { created: 3, skipped: 2, rejected: 5 })
  assert.deepEqual(
    report.rows.map(({ line, status }) => [line, status]),
    [
      [2, 'created'], [3, 'created'], [4, 'skipped'], [5, 'rejected'], [6, 'rejected'],
      [7, 'rejected'], [8, 'created'], [9, 'rejected'], [10, 'rejected'], [11, 'skipped'],
    ],
  )
  assert.ok(report.rows.every(({ reason }) => reason.length > 0))
  assert.match(report.rows.find(({ line }) => line === 9).reason, /formule/)

  const repeated = await upload(sample, cookieA, companyA)
  assert.equal(repeated.status, 200)
  assert.deepEqual((await repeated.json()).counts, { created: 0, skipped: 5, rejected: 5 })
  const saved = await contacts.find({ organizationId: companyA }).sort({ email: 1 }).toArray()
  assert.deepEqual(
    saved.map(({ name, email, phone, source, event }) => [name, email, phone, source, event]),
    [
      ['Tazi, Nadia', 'nadia@exemple.ma', '0600000006', 'LinkedIn', undefined],
      ['Sara Alami', 'sara@exemple.ma', '0600000001', 'LinkedIn', undefined],
      ['Youssef Idrissi', 'youssef@exemple.ma', '0600000002', 'Événement ou salon', 'Gitex'],
    ],
  )
  assert.equal(await contacts.countDocuments({ organizationId: companyB }), 0)
  const otherCompany = await upload(sample, cookieB, companyB)
  assert.deepEqual((await otherCompany.json()).counts, { created: 3, skipped: 2, rejected: 5 })
  assert.equal(await contacts.countDocuments({ organizationId: companyB }), 3)
})

test('deux imports simultanés dédupliquent aussi les contacts sans e-mail', async (t) => {
  const { contacts, organizationIds: [companyA], cookies: [cookie] } = await fixture(t)
  const csv = '\uFEFFnom,email,telephone,source,evenement\r\n'
    + 'Camille,,+212 612-345678,LinkedIn,\r\n'
    + 'Alex,,,Site web,\r\n'
    + 'Champs incomplets,\r\n'
  const responses = await Promise.all([upload(csv, cookie, companyA), upload(csv, cookie, companyA)])
  const reports = await Promise.all(responses.map(async (response) => {
    assert.equal(response.status, 200)
    return response.json()
  }))
  assert.equal(reports.reduce((sum, report) => sum + report.counts.created, 0), 2)
  assert.equal(reports.reduce((sum, report) => sum + report.counts.skipped, 0), 2)
  assert.ok(reports.every(({ counts }) => counts.rejected === 1))
  assert.equal(await contacts.countDocuments({ organizationId: companyA }), 2)
  assert.equal((await contacts.findOne({ organizationId: companyA, name: 'Camille' })).phone, '+212 612-345678')

  const invalid = await upload('mauvais,en-tête\nAlex,alex@example.test', cookie, companyA)
  assert.equal(invalid.status, 400)
  const oversized = await upload('a'.repeat(256 * 1024 + 1), cookie, companyA)
  assert.equal(oversized.status, 413)
  assert.equal(await contacts.countDocuments({ organizationId: companyA }), 2)
})
