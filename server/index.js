import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { MongoClient } from 'mongodb'
import { createApp } from './app.js'
import { parseAllowedInventoryUids, requireInventoryAccess } from './auth.js'

const mode = process.env.NODE_ENV ?? 'development'
if (!['development', 'test', 'production'].includes(mode)) {
  console.error('Set NODE_ENV to development, test, or production.')
  process.exit(1)
}

const isProduction = mode === 'production'
const developmentEnv = new URL('../.env.development', import.meta.url)
let config = process.env
if (!isProduction) {
  config = existsSync(developmentEnv) ? parseEnv(readFileSync(developmentEnv, 'utf8')) : {}
}

const requiredSettings = ['MONGODB_URI', 'MONGODB_DATABASE']
if (isProduction) requiredSettings.push('VITE_FIREBASE_PROJECT_ID', 'VITE_FIREBASE_API_KEY', 'INVENTORY_ALLOWED_UIDS')
const missingSettings = requiredSettings.filter(key => !config[key]?.trim())
if (missingSettings.length) {
  const source = isProduction ? 'the production environment' : '.env.development'
  console.error(`Set ${missingSettings.join(', ')} in ${source}.`)
  process.exit(1)
}

const databaseName = config.MONGODB_DATABASE.trim()
if (!isProduction && !databaseName.endsWith('_test')) {
  console.error('Set MONGODB_DATABASE in .env.development to a database name ending in _test.')
  process.exit(1)
}

const client = new MongoClient(config.MONGODB_URI.trim(), { serverSelectionTimeoutMS: 5000 })
const appOptions = {}
if (isProduction) {
  const allowedUids = parseAllowedInventoryUids(config.INVENTORY_ALLOWED_UIDS)
  const projectId = config.VITE_FIREBASE_PROJECT_ID.trim()
  const auth = getAuth(initializeApp({ projectId }))
  appOptions.authorize = requireInventoryAccess(token => auth.verifyIdToken(token), allowedUids)
  appOptions.firebaseAuthOrigin = `https://${projectId}.firebaseapp.com`
  appOptions.staticDirectory = fileURLToPath(new URL('../dist-production/', import.meta.url))
}

const app = createApp(client.db(databaseName), appOptions)
if (isProduction) app.get('/healthz', (_req, res) => res.status(204).end())

const host = isProduction ? '0.0.0.0' : '127.0.0.1'
const port = Number(config.PORT ?? (isProduction ? 10000 : 3000))
const server = app.listen(port, host, () => {
  console.log(`Property Inventory (${mode}) is listening on ${host}:${server.address().port}.`)
})
process.once('SIGTERM', () => {
  server.close(async () => {
    await client.close()
  })
})
