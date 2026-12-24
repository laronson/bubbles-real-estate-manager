import assert from 'node:assert/strict'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { test } from 'node:test'
import { createApp } from './app.js'
import { parseAllowedInventoryUids, requireInventoryAccess } from './auth.js'

const approvedClaims = {
  uid: 'approved-user',
  email: 'member@example.invalid',
  email_verified: true,
  firebase: { sign_in_provider: 'google.com' },
}

test('production allowlist requires explicit, valid UIDs', () => {
  for (const value of [undefined, '', ' ', ',', 'abc,', 'a,,b', '*', 'a b', 'x'.repeat(129)]) {
    assert.throws(() => parseAllowedInventoryUids(value))
  }
  assert.deepEqual([...parseAllowedInventoryUids('one, two,one')], ['one', 'two'])
  assert.throws(() => requireInventoryAccess(async () => approvedClaims))
  assert.throws(() => requireInventoryAccess(async () => approvedClaims, new Set()))
})

function request(app, method, url, token) {
  return new Promise((resolve, reject) => {
    const socket = new Socket()
    const req = new IncomingMessage(socket)
    const res = new ServerResponse(req)
    req.method = method
    req.url = url
    if (token) req.headers.authorization = 'Bearer ' + token
    req.push(null)
    res.end = () => {
      socket.destroy()
      resolve({ status: res.statusCode, cache: res.getHeader('Cache-Control') })
    }
    app.handle(req, res, err => {
      socket.destroy()
      reject(err ?? new Error('Unhandled response'))
    })
  })
}

test('every inventory API route rejects unauthorized callers before any database access', async () => {
  const db = new Proxy({}, { get() { assert.fail('Unauthorized request reached the database') } })
  const tokens = {
    approved: approvedClaims,
    approvedSecond: { ...approvedClaims, uid: 'second-user', email: 'second@example.invalid' },
    approvedPersonal: { ...approvedClaims, uid: 'personal-user', email: 'personal@gmail.com' },
    external: { ...approvedClaims, uid: 'unapproved-user', email: 'other@example.invalid' },
    sameEmail: { ...approvedClaims, uid: 'unapproved-user' },
    unverified: { ...approvedClaims, email_verified: false },
    password: { ...approvedClaims, firebase: { sign_in_provider: 'password' } },
    noIdentity: { ...approvedClaims, uid: undefined },
  }
  const authorize = requireInventoryAccess(async token => {
    if (!Object.hasOwn(tokens, token)) throw new Error('Invalid token')
    return tokens[token]
  }, parseAllowedInventoryUids('approved-user,second-user,personal-user'))
  const app = createApp(db, { authorize })
  const routes = [
    ...['access', 'buildings', 'contacts', 'search', 'record', 'record/related', 'receipts']
      .map(path => ['GET', '/api/' + path]),
    ['PATCH', '/api/record'],
    ['PATCH', '/api/receipts/assignments'],
  ]
  for (const [token, status] of [
    [undefined, 401], ['invalid', 401], ['external', 403], ['sameEmail', 403],
    ['unverified', 403], ['password', 403], ['noIdentity', 403],
  ]) {
    for (const [method, path] of routes) {
      assert.deepEqual(await request(app, method, path, token), { status, cache: 'private, no-store' })
    }
  }
  for (const token of ['approved', 'approvedSecond', 'approvedPersonal']) {
    assert.equal((await request(app, 'GET', '/api/access', token)).status, 204)
  }
})
