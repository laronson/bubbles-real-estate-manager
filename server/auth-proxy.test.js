import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { createApp } from './app.js'

async function listen(t, handler) {
  const server = createServer(handler)
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  return `http://127.0.0.1:${server.address().port}`
}

test('Firebase sign-in pages pass through without the caller’s credentials', async t => {
  const seen = []
  const upstream = await listen(t, async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    seen.push({ method: req.method, url: req.url, headers: req.headers, body })
    if (req.url.startsWith('/__/auth/away')) return res.writeHead(302, { Location: 'https://accounts.example.invalid/' }).end()
    res.writeHead(200, { 'Content-Type': 'text/html', 'Set-Cookie': 'a=b' }).end('<p>helper</p>')
  })
  const app = await listen(t, createApp({}, {
    authorize: (_req, res) => res.sendStatus(401),
    firebaseAuthOrigin: upstream,
  }))

  const page = await fetch(`${app}/__/auth/handler?state=a%2Fb&code=c`, {
    headers: { Cookie: 'private=1', Authorization: 'Bearer private' },
  })
  assert.equal(page.status, 200)
  assert.equal(await page.text(), '<p>helper</p>')
  assert.match(page.headers.get('content-type'), /^text\/html/)
  assert.equal(page.headers.get('set-cookie'), null)
  assert.equal(seen[0].url, '/__/auth/handler?state=a%2Fb&code=c')
  assert.equal(seen[0].headers.cookie, undefined)
  assert.equal(seen[0].headers.authorization, undefined)

  await fetch(`${app}/__/auth/handler`, {
    method: 'POST', body: 'code=c', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  })
  assert.equal(seen[1].method, 'POST')
  assert.equal(seen[1].body, 'code=c')

  const redirect = await fetch(`${app}/__/auth/away`, { redirect: 'manual' })
  assert.equal(redirect.status, 302)
  assert.equal(redirect.headers.get('location'), 'https://accounts.example.invalid/')

  assert.equal((await fetch(`${app}/__/firebase/init.json`)).status, 200)
  const forwarded = seen.length
  assert.equal((await fetch(`${app}/__/other`)).status, 404)
  assert.equal((await fetch(`${app}/__/auth/%2e%2e/%2e%2e/other`)).status, 404)
  assert.equal((await fetch(`${app}/api/access`)).status, 401)
  assert.equal(seen.length, forwarded)
})

test('an unreachable Firebase origin returns 502', async t => {
  const app = await listen(t, createApp({}, { firebaseAuthOrigin: 'http://127.0.0.1:1' }))
  assert.equal((await fetch(`${app}/__/auth/handler`)).status, 502)
})
