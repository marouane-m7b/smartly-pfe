import assert from 'node:assert/strict'
import test from 'node:test'

const baseUrl = process.env.SMARTLY_TEST_URL ?? 'http://127.0.0.1:3210'

test('la page des contacts affiche un contact de démonstration', async () => {
  const response = await fetch(new URL('/contacts', baseUrl), {
    signal: AbortSignal.timeout(15_000),
  })

  assert.equal(response.status, 200, 'La page /contacts doit être accessible')

  const html = await response.text()
  assert.match(html, /<h1>Contacts<\/h1>/)
  assert.match(html, /<td>Sara Alami<\/td>/)
})
