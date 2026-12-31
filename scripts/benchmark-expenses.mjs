import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { cpus, totalmem } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { MongoClient } from 'mongodb'
import { prepareExpenseReferences } from '../lib/expense-references.mjs'
import { ensureExpenseReportingIndexes } from '../lib/expense-reporting-indexes.mjs'
import {
  approvedExpenseTotals,
  approvedExpenseTotalsPipeline,
  expenseCategories,
  expenseListFilter,
  expenseListSort,
  expensePageSize,
  listExpenses,
  readExpenseSearch,
} from '../lib/expenses.ts'
import { hashPassword } from '../lib/passwords.mjs'

const rowCount = 50_000
const sampleCount = 5
const email = 'dirigeant-benchmark@example.test'
const scope = { organizationId: 'entreprise-a', ownerId: email, role: 'dirigeant' }
const query = { status: 'approuvee', category: 'Transport', from: '2026-07-01', to: '2026-07-31' }
const search = readExpenseSearch(query, scope.role)
const listPath = '/notes-de-frais?' + new URLSearchParams(query)
const dashboardPath = '/notes-de-frais/tableau-de-bord'

async function populate(db) {
  const expenses = db.collection('expenses')
  const statuses = [
    'approuvee', 'approuvee', 'approuvee', 'approuvee', 'comptabilisee',
    'comptabilisee', 'soumise', 'soumise', 'brouillon', 'refusee',
  ]
  const batchSize = 2500
  let expectedTotal = 0
  for (let start = 0; start < rowCount; start += batchSize) {
    const notes = Array.from({ length: batchSize }, (_, index) => {
      const i = start + index
      const rank = Math.floor(i / 2)
      const organizationId = i % 2 === 0 ? 'entreprise-a' : 'entreprise-b'
      const status = statuses[Math.floor(rank / 5) % statuses.length]
      const category = expenseCategories[rank % expenseCategories.length]
      const date = new Date(Date.UTC(2025, Math.floor(rank / 50) % 24, 1 + Math.floor(rank / 1200) % 28))
      const amountInCents = (i * 37) % 200_000 + 1
      if (organizationId === scope.organizationId && (status === 'approuvee' || status === 'comptabilisee')) {
        expectedTotal += amountInCents
      }
      return {
        organizationId, ownerId: 'salarie-benchmark@example.test', status, category, date, amountInCents,
        createdAt: date, submittedAt: date, reviewedAt: date,
        reference: `NDF-${String(rank + 1).padStart(4, '0')}`,
        description: 'Déplacement fictif pour la mesure de performance',
      }
    })
    await expenses.insertMany(notes)
  }
  await prepareExpenseReferences(db)
  assert.equal(await expenses.countDocuments(), rowCount)
  return BigInt(expectedTotal)
}

async function freePort() {
  const socket = createServer()
  socket.listen(0, '127.0.0.1')
  await once(socket, 'listening')
  const { port } = socket.address()
  await new Promise((resolve, reject) => socket.close((error) => error ? reject(error) : resolve()))
  return port
}

async function startApp(databaseName) {
  const port = await freePort()
  const baseUrl = `http://127.0.0.1:${port}`
  const next = fileURLToPath(new URL('../node_modules/next/dist/bin/next', import.meta.url))
  const child = spawn(process.execPath, [next, 'start', '--hostname', '127.0.0.1', '--port', String(port)], {
    env: { ...process.env, MONGODB_DB: databaseName },
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  let spawnError
  child.on('error', (error) => { spawnError = error })
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', (data) => { output = (output + data).slice(-2500) })
  }
  const closed = new Promise((resolve) => child.once('close', resolve))
  const stop = async () => {
    if (child.exitCode === null && !spawnError) child.kill()
    await closed
  }

  const deadline = performance.now() + 15_000
  while (performance.now() < deadline && child.exitCode === null && !spawnError) {
    const response = await fetch(baseUrl + '/connexion', { signal: AbortSignal.timeout(1000) }).catch(() => null)
    if (response?.ok) {
      await response.text()
      return { baseUrl, stop }
    }
    await delay(100)
  }
  await stop()
  throw new Error('Impossible de lancer Next.js en production. Exécutez npm run build.\n' + (spawnError ?? output))
}

function summarizeExplain(explain) {
  const cursor = explain.stages?.find((item) => item.$cursor)?.$cursor ?? explain
  const plan = cursor.queryPlanner.winningPlan
  const { totalDocsExamined, totalKeysExamined, nReturned, executionTimeMillis } = cursor.executionStats
  const stages = new Set()
  const indexes = new Set()
  function visit(node) {
    if (!node || typeof node !== 'object') return
    if (typeof node.stage === 'string') stages.add(node.stage)
    if (typeof node.indexName === 'string') indexes.add(node.indexName)
    for (const child of Object.values(node)) visit(child)
  }
  visit(plan.queryPlan ?? plan)
  return {
    stages: [...stages], indexes: [...indexes], totalDocsExamined, totalKeysExamined, nReturned, executionTimeMillis,
  }
}

async function explainPlans(db) {
  const collection = db.collection('expenses')
  const filter = expenseListFilter(scope, search)
  const list = await collection.find(filter).sort(expenseListSort(scope, search)).limit(expensePageSize)
    .explain('executionStats')
  const count = await collection.aggregate([{ $match: filter }, { $group: { _id: null, n: { $sum: 1 } } }])
    .explain('executionStats')
  const dashboard = await collection.aggregate(approvedExpenseTotalsPipeline(scope.organizationId))
    .explain('executionStats')
  return { list: summarizeExplain(list), count: summarizeExplain(count), dashboard: summarizeExplain(dashboard) }
}

async function measurePage(baseUrl, path, cookie, heading) {
  const timings = []
  for (let i = 0; i <= sampleCount; i++) {
    const start = performance.now()
    const response = await fetch(baseUrl + path, {
      headers: { cookie },
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
    })
    const html = await response.text()
    const elapsed = performance.now() - start
    assert.equal(response.status, 200)
    assert.ok(html.includes(heading))
    if (i > 0) timings.push(elapsed)
  }
  const sorted = [...timings].sort((a, b) => a - b)
  const round = (value) => Number(value.toFixed(1))
  return { samplesMs: timings.map(round), medianMs: round(sorted[2]), maxMs: round(sorted.at(-1)) }
}

const uri = process.env.MONGODB_URI
if (!uri) throw new Error('Renseignez MONGODB_URI dans .env.local.')

const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5_000 })
const db = client.db('smartly_bench_' + randomUUID().replaceAll('-', ''))
let app
try {
  const expectedTotal = await populate(db)
  const password = randomBytes(18).toString('base64url')
  await db.collection('organizations').insertOne({ _id: scope.organizationId, name: 'Entreprise benchmark' })
  await db.collection('users').insertOne({
    _id: email,
    passwordHash: await hashPassword(password),
    memberships: [{ organizationId: scope.organizationId, role: scope.role }],
  })

  app = await startApp(db.databaseName)
  const login = await fetch(app.baseUrl + '/auth/login', {
    method: 'POST',
    headers: { origin: app.baseUrl },
    body: new URLSearchParams({ email, password }),
    redirect: 'manual',
    signal: AbortSignal.timeout(10_000),
  })
  assert.equal(login.headers.get('location'), '/contacts')
  const cookie = login.headers.get('set-cookie')?.split(';', 1)[0]
  assert.ok(cookie)

  async function capture() {
    const plans = await explainPlans(db)
    const list = await measurePage(app.baseUrl, listPath, cookie, '<h1>Notes à traiter</h1>')
    const dashboard = await measurePage(app.baseUrl, dashboardPath, cookie, '<h1>Tableau de bord des notes de frais</h1>')
    return { plans, httpMs: { list, dashboard } }
  }

  const baselineList = await listExpenses(db, scope, search)
  const baselineTotals = await approvedExpenseTotals(db, scope.organizationId)
  assert.equal(baselineList.expenses.length, expensePageSize)
  assert.equal(baselineTotals.byMonth.reduce((sum, [, amount]) => sum + amount, BigInt(0)), expectedTotal)
  assert.equal(baselineTotals.byCategory.reduce((sum, { total }) => sum + total, BigInt(0)), expectedTotal)

  const before = await capture()
  await ensureExpenseReportingIndexes(db)
  const after = await capture()
  assert.deepEqual(await listExpenses(db, scope, search), baselineList)
  assert.deepEqual(await approvedExpenseTotals(db, scope.organizationId), baselineTotals)

  const { version } = await db.command({ buildInfo: 1 })
  console.log(JSON.stringify({
    node: process.version, mongodb: version, cpu: cpus()[0]?.model.trim(),
    ramGiB: Number((totalmem() / 1024 ** 3).toFixed(1)),
    rowCount, matchingListRows: baselineList.total, sampleCount, before, after,
  }, null, 2))
  assert.ok(after.httpMs.list.maxMs < 500, 'La liste a dépassé 500 ms après indexation.')
  assert.ok(after.httpMs.dashboard.maxMs < 500, 'Le tableau de bord a dépassé 500 ms après indexation.')
} finally {
  try {
    await app?.stop()
    await db.dropDatabase()
  } finally {
    await client.close()
  }
}
