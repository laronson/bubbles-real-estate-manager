import express from 'express'
import { BSON } from 'mongodb'
import { randomUUID } from 'node:crypto'
import {
  buildingCollection, findRelationships, idKey, propertyOptions,
  propertyRelationships, recordIdentity, relationshipCollection, serialize, unitCollection,
} from './inventory.js'

const { EJSON } = BSON

export const receiptCollection = 'receipts'

function receiptAssignment(links, buildings) {
  if (!links.length) return { buildingId: '', unitId: '' }
  const buildingIds = new Set(links.filter(link => link.type === propertyRelationships.buildingRecord).map(link => link.propertyId))
  const unitIds = new Set(links.filter(link => link.type === propertyRelationships.unitRecord).map(link => link.propertyId))
  const candidates = buildings.filter(building =>
    (!buildingIds.size || buildingIds.has(idKey(building._id))) &&
    [...unitIds].every(id => building.units.some(unit => idKey(unit._id) === id)))
  if (buildingIds.size > 1 || unitIds.size > 1 || candidates.length !== 1) {
    return { buildingId: '', unitId: '', assignmentNeedsReview: true }
  }
  return { buildingId: idKey(candidates[0]._id), unitId: [...unitIds][0] ?? '' }
}

class ReceiptAssignmentError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export function createReceiptsRouter(db) {
  const router = express.Router()

  const receiptPropertyTypes = {
    [propertyRelationships.buildingRecord]: buildingCollection,
    [propertyRelationships.unitRecord]: unitCollection,
  }

  async function receiptPropertyLinks(receipts, session) {
    const endpoints = receipts.map(({ _id }) => ({ collection: receiptCollection, id: _id }))
    const links = await findRelationships(db, endpoints, { $in: Object.keys(receiptPropertyTypes) }, {
      session, projection: { endpointA: 1, endpointB: 1, type: 1 },
    })
    const byReceipt = new Map()
    for (const { _id, type, endpointA, endpointB } of links) {
      const [receipt, property] = endpointA?.collection === receiptCollection
        ? [endpointA, endpointB] : [endpointB, endpointA]
      if (receipt?.collection !== receiptCollection || property?.collection !== receiptPropertyTypes[type] ||
          !Object.hasOwn(property, 'id')) continue
      const key = idKey(receipt.id)
      const entries = byReceipt.get(key) ?? []
      entries.push({ _id, type, propertyId: idKey(property.id) })
      byReceipt.set(key, entries)
    }
    return byReceipt
  }

  router.get('/', async (_req, res) => {
    const [buildings, receipts] = await Promise.all([
      propertyOptions(db),
      db.collection(receiptCollection).find({}, {
        projection: {
          description: 1, receiptDate: 1, receiptUrl: 1, amount: 1, currency: 1, paymentStatus: 1, assignmentVersion: 1,
        },
        promoteValues: false,
      }).sort({ receiptDate: -1, _id: -1 }).toArray(),
    ])
    const links = await receiptPropertyLinks(receipts)
    res.json({
      buildings: buildings.map(({ _id, name, address, units }) => ({
        id: idKey(_id), name, address, units: units.map(unit => ({ id: idKey(unit._id), label: unit.label })),
      })),
      receipts: receipts.map(({ _id, assignmentVersion, ...receipt }) => ({
        ...serialize(receipt),
        ...recordIdentity(_id),
        key: idKey(_id),
        assignmentVersion: assignmentVersion ?? null,
        ...receiptAssignment(links.get(idKey(_id)) ?? [], buildings),
      })),
    })
  })

  router.patch('/assignments', express.json(), async (req, res) => {
    const { changes } = req.body ?? {}
    const invalid = 'Enter a valid building and optional unit for each receipt.'
    if (!Array.isArray(changes) || !changes.length || changes.some(change =>
      !change || typeof change.receiptId !== 'string' ||
      typeof change.buildingId !== 'string' || typeof change.unitId !== 'string' ||
      (!change.buildingId && change.unitId) ||
      (change.assignmentVersion !== null && typeof change.assignmentVersion !== 'string')) ||
      new Set(changes.map(change => change.receiptId)).size !== changes.length) {
      return res.status(400).json({ error: invalid })
    }

    let receiptIds
    try {
      receiptIds = changes.map(({ receiptId }) => {
        const id = EJSON.parse(receiptId, { relaxed: false })
        if (idKey(id) !== receiptId) throw new Error('Invalid receipt ID')
        return id
      })
    } catch {
      return res.status(400).json({ error: invalid })
    }

    const receipts = db.collection(receiptCollection)
    const relationships = db.collection(relationshipCollection)
    const assignments = await db.client.withSession(session => session.withTransaction(async () => {
      const records = await receipts.find({ $or: receiptIds.map(id => ({ _id: { $eq: id } })) }, {
        projection: { assignmentVersion: 1 }, promoteValues: false, session,
      }).toArray()
      const byId = new Map(records.map(record => [idKey(record._id), record]))
      if (changes.some(change => !byId.has(change.receiptId))) {
        throw new ReceiptAssignmentError(404, 'A receipt was not found. Reload the page and try again.')
      }

      const buildings = new Map((await propertyOptions(db, session)).map(building => [idKey(building._id), building]))
      const links = await receiptPropertyLinks(records, session)
      const receiptWrites = []
      const relationshipWrites = []
      const saved = changes.map(change => {
        const receipt = byId.get(change.receiptId)
        const building = buildings.get(change.buildingId)
        const unit = building?.units.find(unit => idKey(unit._id) === change.unitId)
        if ((change.buildingId && !building) || (change.unitId && !unit)) {
          throw new ReceiptAssignmentError(400, invalid)
        }

        const desired = new Map()
        if (building) desired.set(propertyRelationships.buildingRecord, { collection: buildingCollection, id: building._id })
        if (unit) desired.set(propertyRelationships.unitRecord, { collection: unitCollection, id: unit._id })
        const previous = links.get(change.receiptId) ?? []
        const obsolete = previous.filter(({ type, propertyId }) => {
          const target = desired.get(type)
          if (!target || propertyId !== idKey(target.id)) return true
          desired.delete(type)
          return false
        })
        let assignmentVersion = receipt.assignmentVersion ?? null
        if (obsolete.length || desired.size) {
          if (assignmentVersion !== change.assignmentVersion) {
            throw new ReceiptAssignmentError(409, 'A receipt assignment changed. Reload the page before saving again.')
          }
          assignmentVersion = randomUUID()
          receiptWrites.push({ updateOne: {
            filter: { _id: { $eq: receipt._id } },
            update: { $set: { assignmentVersion } },
          } })
          for (const { _id } of obsolete) relationshipWrites.push({ deleteOne: { filter: { _id: { $eq: _id } } } })
          const receiptEndpoint = { collection: receiptCollection, id: receipt._id }
          for (const [type, endpoint] of desired) {
            const [endpointA, endpointB] = [receiptEndpoint, endpoint]
              .sort((a, b) => a.collection.localeCompare(b.collection))
            relationshipWrites.push({ insertOne: { document: {
              _id: randomUUID(), type, endpointA, endpointB,
              description: type === propertyRelationships.buildingRecord ? 'Receipt for building' : 'Receipt for unit',
            } } })
          }
        }

        const { receiptId, buildingId, unitId } = change
        return { receiptId, buildingId, unitId, assignmentVersion }
      })

      // Updating the receipt serializes concurrent changes to either property link.
      if (receiptWrites.length) await receipts.bulkWrite(receiptWrites, { session })
      if (relationshipWrites.length) await relationships.bulkWrite(relationshipWrites, { session })
      return saved
    }))
    res.json({ assignments })
  })

  router.use((error, _req, res, next) => {
    if (error instanceof ReceiptAssignmentError) return res.status(error.status).json({ error: error.message })
    next(error)
  })

  return router
}
