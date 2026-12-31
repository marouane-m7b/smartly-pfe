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
    assert.ok((await page.text()).includes('href="/notes-de-frais"'))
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

test('seul le propriétaire soumet son brouillon et seul son dirigeant le voit', async (t) => {
  const tag = randomUUID()
  const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5_000 })
  const expenses = client.db(process.env.MONGODB_DB).collection('expenses')
  const common = { date: new Date('2026-12-30'), amountInCents: 29, category: 'Transport', createdAt: new Date() }
  const ownDescription = `Brouillon ${tag}`
  const colleagueDescription = `Brouillon du collègue ${tag}`
  const otherDescription = `Note soumise B ${tag}`
  const descriptions = [ownDescription, colleagueDescription, otherDescription]
  t.after(async () => {
    try {
      await expenses.deleteMany({ description: { $in: descriptions } })
    } finally {
      await client.close()
    }
  })
  const { insertedIds } = await expenses.insertMany([
    { ...common, organizationId: 'entreprise-a', ownerId: employeeA, status: 'brouillon', description: ownDescription },
    { ...common, organizationId: 'entreprise-a', ownerId: 'autre-salarie@example.test', status: 'brouillon', description: colleagueDescription },
    { ...common, organizationId: 'entreprise-b', ownerId: employeeB, status: 'soumise',
      submittedAt: new Date(), description: otherDescription },
  ])
  const submitPath = (id) => `/notes-de-frais/${id}/soumettre`
  const employee = await login(t, employeeA)
  const managerA = await login(t, 'dirigeant-a@example.test')
  const managerB = await login(t, 'dirigeant-b@example.test')

  async function expenseHtml(cookie) {
    const response = await request('/notes-de-frais', { headers: { cookie } })
    assert.equal(response.status, 200)
    return response.text()
  }

  const draftPage = await expenseHtml(employee)
  assert.ok(draftPage.includes(`action="${submitPath(insertedIds[0])}"`))
  assert.ok(!(await expenseHtml(managerA)).includes(ownDescription))
  assert.equal((await post(submitPath(insertedIds[0]), {}, managerA)).status, 403)
  assert.equal((await post(submitPath(insertedIds[1]), {}, employee)).status, 404)
  assert.equal((await post(submitPath(insertedIds[2]), {}, employee)).status, 404)
  assert.equal((await expenses.findOne({ _id: insertedIds[1] })).status, 'brouillon')

  const attempts = await Promise.all([
    post(submitPath(insertedIds[0]), {}, employee),
    post(submitPath(insertedIds[0]), {}, employee),
  ])
  assert.deepEqual(attempts.map(({ status }) => status).sort(), [303, 409])
  assert.equal(attempts.find(({ status }) => status === 303).headers.get('location'), '/notes-de-frais')
  const submitted = await expenses.findOne({ _id: insertedIds[0] })
  assert.equal(submitted.status, 'soumise')
  assert.ok(submitted.submittedAt instanceof Date)
  assert.equal(submitted.amountInCents, 29)

  const employeePage = await expenseHtml(employee)
  assert.ok(employeePage.includes(ownDescription))
  assert.ok(!employeePage.includes(`action="${submitPath(insertedIds[0])}"`))
  const visibleToA = await expenseHtml(managerA)
  assert.ok(visibleToA.includes(ownDescription))
  assert.ok(!visibleToA.includes(colleagueDescription))
  assert.ok(!visibleToA.includes(otherDescription))
  const visibleToB = await expenseHtml(managerB)
  assert.ok(visibleToB.includes(otherDescription))
  assert.ok(!visibleToB.includes(ownDescription))
})

async function submittedExpense(t) {
  const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5_000 })
  const collection = client.db(process.env.MONGODB_DB).collection('expenses')
  const description = `Note à examiner ${randomUUID()}`
  let id
  t.after(async () => {
    try {
      if (id) await collection.deleteOne({ _id: id })
    } finally {
      await client.close()
    }
  })

  const { insertedId } = await collection.insertOne({
    organizationId: 'entreprise-a',
    ownerId: employeeA,
    date: new Date(draft.date),
    amountInCents: 1000,
    category: draft.category,
    description,
    status: 'soumise',
    createdAt: new Date(),
    submittedAt: new Date(),
  })
  id = insertedId
  const path = `/notes-de-frais/${insertedId}`
  return { path, read: () => collection.findOne({ _id: insertedId }) }
}

function revisionFromHtml(html) {
  const input = html.match(/<input[^>]*name="revision"[^>]*>/)?.[0]
  const revision = input?.match(/value="(\d+)"/)?.[1]
  assert.ok(revision, 'La version affichée doit être envoyée avec le formulaire.')
  return revision
}

test('le dirigeant doit relire le montant si le salarié modifie une note déjà ouverte', async (t) => {
  const expense = await submittedExpense(t)
  const employee = await login(t, employeeA)
  const employeeFromB = await login(t, employeeB)
  const manager = await login(t, 'dirigeant-a@example.test')
  const managerB = await login(t, 'dirigeant-b@example.test')
  const reviewPath = expense.path + '/examiner'

  const firstReview = await request(reviewPath, { headers: { cookie: manager } })
  assert.equal(firstReview.status, 200)
  const firstHtml = await firstReview.text()
  assert.match(firstHtml, /10,00\s+MAD/)
  const oldRevision = revisionFromHtml(firstHtml)
  assert.equal(oldRevision, '0')
  assert.equal((await request(reviewPath, { headers: { cookie: managerB } })).status, 404)
  assert.equal((await post(expense.path + '/decider', { revision: oldRevision, decision: 'approve' }, managerB)).status, 404)
  assert.equal((await post(expense.path + '/decider', { revision: oldRevision, decision: 'approve' }, employee)).status, 403)
  assert.equal((await request(expense.path + '/modifier', { headers: { cookie: employeeFromB } })).status, 404)
  assert.equal((await post(expense.path + '/enregistrer', { ...draft, revision: oldRevision }, employeeFromB)).status, 404)

  const editPage = await request(expense.path + '/modifier', { headers: { cookie: employee } })
  assert.equal(editPage.status, 200)
  const employeeRevision = revisionFromHtml(await editPage.text())
  const correction = { ...draft, amount: '19,99', revision: employeeRevision }
  const edit = await post(expense.path + '/enregistrer', correction, employee)
  assert.equal(edit.headers.get('location'), '/notes-de-frais')

  const stale = await post(expense.path + '/decider', { revision: oldRevision, decision: 'approve' }, manager)
  assert.equal(stale.status, 303)
  assert.equal(stale.headers.get('location'), reviewPath + '?erreur=conflict')
  const unapproved = await expense.read()
  assert.equal(unapproved.status, 'soumise')
  assert.equal(unapproved.amountInCents, 1999)

  const latest = await request(stale.headers.get('location'), { headers: { cookie: manager } })
  const latestHtml = await latest.text()
  assert.match(latestHtml, /La note a changé/)
  assert.match(latestHtml, /19,99\s+MAD/)
  const newRevision = revisionFromHtml(latestHtml)
  assert.equal(newRevision, '1')
  const approval = await post(expense.path + '/decider', { revision: newRevision, decision: 'approve' }, manager)
  assert.equal(approval.headers.get('location'), '/notes-de-frais')

  const blockedEdit = await post(expense.path + '/enregistrer', { ...correction, revision: newRevision, amount: '20,00' }, employee)
  assert.equal(blockedEdit.headers.get('location'), expense.path + '/modifier?erreur=conflict')
  const saved = await expense.read()
  assert.equal(saved.status, 'approuvee')
  assert.equal(saved.amountInCents, 1999)
})

test('le refus exige un motif et la correction permet de soumettre un nouveau brouillon', async (t) => {
  const expense = await submittedExpense(t)
  const manager = await login(t, 'dirigeant-a@example.test')
  const employee = await login(t, employeeA)
  const reject = { revision: '0', decision: 'reject' }

  const invalid = await post(expense.path + '/decider', { ...reject, refusalReason: '   ' }, manager)
  assert.equal(invalid.headers.get('location'), expense.path + '/examiner?erreur=refusal')
  assert.equal((await expense.read()).status, 'soumise')

  const refusalReason = 'Préciser le déplacement'
  const refused = await post(expense.path + '/decider', { ...reject, refusalReason }, manager)
  assert.equal(refused.headers.get('location'), '/notes-de-frais')
  const saved = await expense.read()
  assert.equal(saved.status, 'refusee')
  assert.equal(saved.refusalReason, refusalReason)
  const list = await request('/notes-de-frais', { headers: { cookie: employee } })
  assert.ok((await list.text()).includes(refusalReason))

  const edit = await post(expense.path + '/enregistrer', { ...draft, revision: '0' }, employee)
  assert.equal(edit.headers.get('location'), '/notes-de-frais')
  const corrected = await expense.read()
  assert.equal(corrected.status, 'brouillon')
  assert.equal(corrected.refusalReason, undefined)
  assert.equal(corrected.revision, 1)
  assert.equal((await post(expense.path + '/soumettre', {}, employee)).status, 303)
  assert.equal((await expense.read()).status, 'soumise')
})

test('le comptable traite uniquement les notes approuvées de l’entreprise active', async (t) => {
  const tag = randomUUID()
  const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5_000 })
  const db = client.db(process.env.MONGODB_DB)
  const expenses = db.collection('expenses')
  const companyA = 'account-a-' + tag
  const companyB = 'account-b-' + tag
  const companies = [companyA, companyB]
  const [accountantId, managerId, employeeId] = ['accountant', 'manager', 'employee']
    .map(role => role + '-' + tag + '@example.test')
  const approvedA = `Approuvée A ${tag}`
  const approvedB = `Approuvée B ${tag}`
  const pendingA = `En attente A ${tag}`
  const descriptions = [approvedA, approvedB, pendingA]
  t.after(async () => {
    try {
      await expenses.deleteMany({ description: { $in: descriptions } })
      await db.collection('organizations').deleteMany({ _id: { $in: companies } })
      await db.collection('users').deleteMany({ _id: { $in: [accountantId, managerId, employeeId] } })
    } finally {
      await client.close()
    }
  })

  const { passwordHash } = await db.collection('users').findOne({ _id: employeeA })
  await db.collection('organizations').insertMany(companies.map(_id => ({ _id, name: _id })))
  await db.collection('users').insertMany([
    { _id: accountantId, passwordHash, memberships: companies.map(organizationId => ({ organizationId, role: 'comptable' })) },
    { _id: managerId, passwordHash, memberships: [{ organizationId: companyA, role: 'dirigeant' }] },
    { _id: employeeId, passwordHash, memberships: [{ organizationId: companyA, role: 'salarie' }] },
  ])
  const shared = { date: new Date(draft.date), amountInCents: 1999, category: draft.category, createdAt: new Date() }
  const { insertedIds } = await expenses.insertMany([
    { ...shared, organizationId: companyA, ownerId: employeeId, description: approvedA, status: 'approuvee',
      reviewedAt: new Date() },
    { ...shared, organizationId: companyB, ownerId: employeeB, description: approvedB, status: 'approuvee',
      reviewedAt: new Date() },
    { ...shared, organizationId: companyA, ownerId: employeeId, description: pendingA, status: 'soumise' },
  ])
  const accountPath = (id) => `/notes-de-frais/${id}/comptabiliser`
  const accountant = await login(t, accountantId)
  const manager = await login(t, managerId)
  const employee = await login(t, employeeId)

  const first = await request('/notes-de-frais', { headers: { cookie: accountant } })
  assert.equal(first.status, 200)
  const firstHtml = await first.text()
  assert.ok(firstHtml.includes('<h1>Notes à comptabiliser</h1>'))
  assert.ok(firstHtml.includes(approvedA))
  assert.ok(!firstHtml.includes(approvedB))
  assert.ok(!firstHtml.includes(pendingA))
  assert.ok(firstHtml.includes('name="returnTo"'))
  assert.ok(firstHtml.includes(`action="${accountPath(insertedIds[0])}"`))
  assert.equal((await post(accountPath(insertedIds[0]), {}, manager)).status, 403)
  assert.equal((await post(accountPath(insertedIds[0]), {}, employee)).status, 403)
  assert.equal((await post(accountPath(insertedIds[1]), {}, accountant)).status, 404)
  assert.equal((await post(accountPath(insertedIds[2]), {}, accountant)).status, 404)
  assert.equal((await expenses.findOne({ _id: insertedIds[2] })).status, 'soumise')

  const accounted = await post(accountPath(insertedIds[0]), {}, accountant)
  assert.equal(accounted.status, 303)
  const redirectTo = accounted.headers.get('location')
  assert.equal(redirectTo, '/notes-de-frais?succes=comptabilisee')
  const queue = await request(redirectTo, { headers: { cookie: accountant } })
  const queueHtml = await queue.text()
  assert.ok(queueHtml.includes('La note a été comptabilisée.'))
  assert.ok(!queueHtml.includes(approvedA))
  const saved = await expenses.findOne({ _id: insertedIds[0] })
  assert.equal(saved.status, 'comptabilisee')
  assert.equal(saved.accountedBy, accountantId)
  assert.ok(saved.accountedAt instanceof Date)
  assert.equal(saved.amountInCents, 1999)
  assert.equal((await post(accountPath(insertedIds[0]), {}, accountant)).status, 409)
  const employeePage = await request('/notes-de-frais', { headers: { cookie: employee } })
  assert.ok((await employeePage.text()).includes('<td>Comptabilisée</td>'))

  const changed = await post('/auth/company', { organizationId: companyB, returnTo: '/notes-de-frais' }, accountant)
  assert.equal(changed.status, 303)
  assert.equal(changed.headers.get('location'), '/notes-de-frais')
  const second = await request('/notes-de-frais', { headers: { cookie: accountant } })
  const secondHtml = await second.text()
  assert.ok(secondHtml.includes(approvedB))
  assert.ok(!secondHtml.includes(approvedA))
  assert.equal((await post(accountPath(insertedIds[0]), {}, accountant)).status, 404)
  assert.equal((await post(accountPath(insertedIds[1]), {}, accountant)).status, 303)
})

test('50 créations simultanées reçoivent des références distinctes dans leur entreprise', async (t) => {
  const tag = randomUUID()
  const organizations = [`ref-a-${tag}`, `ref-b-${tag}`]
  const emails = [`ref-a-${tag}@example.test`, `ref-b-${tag}@example.test`]
  const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5_000 })
  const db = client.db(process.env.MONGODB_DB)
  const expenses = db.collection('expenses')
  const users = db.collection('users')
  t.after(async () => {
    try {
      await expenses.deleteMany({ organizationId: { $in: organizations } })
      await db.collection('expenseCounters').deleteMany({ _id: { $in: organizations } })
      await users.deleteMany({ _id: { $in: emails } })
    } finally {
      await client.close()
    }
  })

  const seededUser = await users.findOne({ _id: employeeA })
  assert.ok(seededUser, 'Initialisez les comptes de démonstration avant les tests.')
  await users.insertMany(emails.map((email, index) => ({
    _id: email,
    passwordHash: seededUser.passwordHash,
    memberships: [{ organizationId: organizations[index], role: 'salarie' }],
  })))

  const cookieA = await login(t, emails[0])
  const cookieB = await login(t, emails[1])
  const responses = await Promise.all([
    ...Array.from({ length: 50 }, (_, index) => post(createPath, { ...draft, description: `Lot ${index}` }, cookieA)),
    post(createPath, draft, cookieB),
  ])
  assert.deepEqual(responses.map(({ status }) => status), Array(51).fill(303))
  assert.ok(responses.every((response) => response.headers.get('location') === '/notes-de-frais'))

  const saved = await expenses.find({ organizationId: organizations[0] }).toArray()
  const references = saved.map(({ reference }) => reference).sort()
  assert.deepEqual(
    references,
    Array.from({ length: 50 }, (_, index) => `NDF-${String(index + 1).padStart(4, '0')}`),
  )
  assert.equal(await expenses.countDocuments({ organizationId: organizations[1], reference: 'NDF-0001' }), 1)
  await assert.rejects(
    expenses.insertOne({ organizationId: organizations[0], reference: 'NDF-0001' }),
    { code: 11000 },
  )
  const page = await request('/notes-de-frais', { headers: { cookie: cookieA } })
  assert.match(await page.text(), /<td>NDF-\d{4}<\/td>/)
})

async function reportFixtures(t, accounts) {
  const tag = randomUUID()
  const organizationIds = [`report-a-${tag}`, `report-b-${tag}`]
  const emails = accounts.map(({ name }) => `${name}-${tag}@example.test`)
  const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5_000 })
  const db = client.db(process.env.MONGODB_DB)
  const expenses = db.collection('expenses')
  const organizations = db.collection('organizations')
  const users = db.collection('users')
  t.after(async () => {
    try {
      await expenses.deleteMany({ organizationId: { $in: organizationIds } })
      await organizations.deleteMany({ _id: { $in: organizationIds } })
      await users.deleteMany({ _id: { $in: emails } })
    } finally {
      await client.close()
    }
  })

  const seededUser = await users.findOne({ _id: employeeA })
  assert.ok(seededUser)
  await organizations.insertMany(organizationIds.map((_id, index) => ({ _id, name: `Reporting ${index + 1} ${tag}` })))
  await users.insertMany(accounts.map(({ role, companies }, index) => ({
    _id: emails[index],
    passwordHash: seededUser.passwordHash,
    memberships: companies.map((company) => ({ organizationId: organizationIds[company], role })),
  })))
  return { expenses, organizationIds, emails }
}

test('la liste applique les filtres côté serveur et conserve la propriété entre les pages', async (t) => {
  const { expenses, organizationIds: [organizationA, organizationB], emails: [employee] } =
    await reportFixtures(t, [{ name: 'filtre', role: 'salarie', companies: [0] }])
  const base = {
    organizationId: organizationA, ownerId: employee, amountInCents: 29, category: 'Transport',
    date: new Date('2026-12-29T00:00:00Z'), createdAt: new Date(), status: 'approuvee',
  }
  const matches = Array.from({ length: 22 }, (_, index) => ({ ...base, description: `Note filtrée ${index + 1}` }))
  const exclusions = [
    { ...base, organizationId: organizationB, description: 'Autre entreprise' },
    { ...base, ownerId: 'collegue@example.test', description: 'Autre salarié' },
    { ...base, status: 'brouillon', description: 'Autre statut' },
    { ...base, category: 'Repas', description: 'Autre catégorie' },
    { ...base, date: new Date('2026-12-30T00:00:00Z'), description: 'Jour suivant' },
  ]
  await expenses.insertMany([...matches, ...exclusions])
  const cookie = await login(t, employee)
  const filters = new URLSearchParams({
    from: '2026-12-29', to: '2026-12-29', status: 'approuvee', category: 'Transport', organizationId: organizationB,
  })
  const first = await request(`/notes-de-frais?${filters}`, { headers: { cookie } })
  assert.equal(first.status, 200)
  const firstHtml = await first.text()
  assert.ok(firstHtml.includes('22 notes'))
  assert.ok(firstHtml.includes('Page 1 sur 2'))
  assert.equal((firstHtml.match(/<td>Note filtrée \d+<\/td>/g) ?? []).length, 20)

  const next = firstHtml.match(/href="([^"]+)">Suivante<\/a>/)?.[1]
  assert.ok(next)
  const second = await request(next.replaceAll('&amp;', '&'), { headers: { cookie } })
  const secondHtml = await second.text()
  assert.ok(secondHtml.includes('Page 2 sur 2'))
  assert.equal((secondHtml.match(/<td>Note filtrée \d+<\/td>/g) ?? []).length, 2)
  assert.ok(secondHtml.includes('<td>Note filtrée 1</td>'))
  for (const { description } of exclusions) {
    assert.ok(!firstHtml.includes(`<td>${description}</td>`))
    assert.ok(!secondHtml.includes(`<td>${description}</td>`))
  }

  const invalidDates = await request('/notes-de-frais?from=2026-12-30&to=2026-12-29', { headers: { cookie } })
  assert.match(await invalidDates.text(), /La date de début doit précéder ou être égale à la date de fin/)
})

test('le tableau de bord totalise les notes approuvées par mois et catégorie dans l’entreprise active', async (t) => {
  const { expenses, organizationIds: [organizationA, organizationB], emails: [manager, accountant, employee] } =
    await reportFixtures(t, [
      { name: 'direction', role: 'dirigeant', companies: [0] },
      { name: 'comptabilite', role: 'comptable', companies: [0, 1] },
      { name: 'employe', role: 'salarie', companies: [0] },
    ])
  const base = {
    organizationId: organizationA, ownerId: employee, status: 'approuvee', category: 'Transport',
    date: new Date('2026-12-31T23:59:59Z'), description: 'Total de démonstration', createdAt: new Date(),
  }
  await expenses.insertMany([
    { ...base, amountInCents: 29 },
    { ...base, status: 'comptabilisee', amountInCents: 1999 },
    { ...base, date: new Date('2027-01-01T00:00:00Z'), category: 'Repas', amountInCents: 10001 },
    { ...base, status: 'refusee', amountInCents: 999999 },
    { ...base, status: 'soumise', amountInCents: 999999 },
    { ...base, organizationId: organizationB, category: 'Fournitures', amountInCents: 12500 },
  ])

  const managerCookie = await login(t, manager)
  const accountantCookie = await login(t, accountant)
  const employeeCookie = await login(t, employee)
  const dashboard = '/notes-de-frais/tableau-de-bord'
  const employeeAccess = await request(dashboard, { headers: { cookie: employeeCookie } })
  assert.equal(employeeAccess.headers.get('location'), '/notes-de-frais')

  for (const cookie of [managerCookie, accountantCookie]) {
    const response = await request(`${dashboard}?organizationId=${organizationB}`, { headers: { cookie } })
    assert.equal(response.status, 200)
    const html = await response.text()
    assert.match(html, /<td>décembre 2026<\/td><td>20,28\s+MAD<\/td>/)
    assert.match(html, /<td>janvier 2027<\/td><td>100,01\s+MAD<\/td>/)
    assert.match(html, /<td>Transport<\/td><td>20,28\s+MAD<\/td>/)
    assert.match(html, /<td>Repas<\/td><td>100,01\s+MAD<\/td>/)
    assert.doesNotMatch(html, /125,00\s+MAD|Fournitures/)
  }

  const switched = await post('/auth/company', { organizationId: organizationB, returnTo: dashboard }, accountantCookie)
  assert.equal(switched.headers.get('location'), dashboard)
  const companyB = await request(dashboard, { headers: { cookie: accountantCookie } })
  const html = await companyB.text()
  assert.match(html, /<td>Fournitures<\/td><td>125,00\s+MAD<\/td>/)
  assert.doesNotMatch(html, /20,28\s+MAD|100,01\s+MAD/)
})
