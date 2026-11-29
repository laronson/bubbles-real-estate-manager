import { existsSync, readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { MongoClient } from 'mongodb'
import { createApp } from './app.js'

const developmentEnv = new URL('../.env.development', import.meta.url)
const config = existsSync(developmentEnv) ? parseEnv(readFileSync(developmentEnv, 'utf8')) : {}
const uri = config.MONGODB_URI?.trim()
if (!uri) {
  console.error('Set MONGODB_URI in .env.development to connect to the test database.')
  process.exit(1)
}

const databaseName = config.MONGODB_DATABASE?.trim()
if (!databaseName?.endsWith('_test')) {
  console.error('Set MONGODB_DATABASE in .env.development to a database name ending in _test.')
  process.exit(1)
}

const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 })
const db = client.db(databaseName)
createApp(db).listen(3000, '127.0.0.1', () => {
  console.log('Property Inventory is available at http://127.0.0.1:3000')
})
