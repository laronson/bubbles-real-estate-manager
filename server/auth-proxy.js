import express from 'express'

const forwardedRequestHeaders = ['accept', 'accept-language', 'content-type', 'user-agent']
const forwardedResponseHeaders = ['cache-control', 'content-security-policy', 'content-type', 'location', 'referrer-policy']

// Firebase's redirect sign-in needs its helper pages on the app's own domain:
// Safari blocks the storage they share with the app when they load from another site.
export function createFirebaseAuthProxy(origin) {
  const router = express.Router()

  async function forward(req, res) {
    const url = new URL(req.originalUrl, origin)
    if (url.origin !== origin || !url.pathname.startsWith('/__/')) return res.sendStatus(404)
    const headers = {}
    for (const name of forwardedRequestHeaders) {
      const value = req.get(name)
      if (value) headers[name] = value
    }

    let upstream
    let body
    try {
      upstream = await fetch(url, {
        method: req.method,
        headers,
        body: req.method === 'POST' && req.body?.length ? req.body : undefined,
        redirect: 'manual',
        signal: AbortSignal.timeout(10_000),
      })
      body = Buffer.from(await upstream.arrayBuffer())
    } catch {
      return res.status(502).type('text').send('Google sign-in is unavailable. Try again.')
    }

    for (const name of forwardedResponseHeaders) {
      const value = upstream.headers.get(name)
      if (value) res.set(name, value)
    }
    res.status(upstream.status).end(body)
  }

  router.get(['/__/auth/*path', '/__/firebase/init.json'], forward)
  router.post('/__/auth/*path', express.raw({ type: () => true, limit: '100kb' }), forward)
  return router
}
