import { BSON } from 'mongodb'

const { EJSON } = BSON

export const buildingCollection = 'buildings'
export const unitCollection = 'units'
export const relationshipCollection = 'relationships'
export const propertyRelationships = {
  buildingUnit: 'building_unit',
  buildingRecord: 'property_building',
  unitRecord: 'property_unit',
}
export const inventoryTimeZone = 'America/New_York'
const easternDate = new Intl.DateTimeFormat('en-US', {
  timeZone: inventoryTimeZone,
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  second: '2-digit',
  timeZoneName: 'short',
})

function formatDates(value) {
  if (value instanceof Date) return easternDate.format(value)
  if (Array.isArray(value)) return value.map(formatDates)
  if (value && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, field]) => [key, formatDates(field)]))
  }
  return value
}

export function serialize(value) {
  return EJSON.serialize(formatDates(value), { relaxed: false })
}

export function endpointKey({ collection, id }) {
  return idKey([collection, id])
}

export function idsByCollection(endpoints) {
  const groups = new Map()
  for (const endpoint of endpoints) {
    if (!endpoint || typeof endpoint.collection !== 'string' || !Object.hasOwn(endpoint, 'id')) continue
    const ids = groups.get(endpoint.collection) ?? new Map()
    ids.set(endpointKey(endpoint), endpoint.id)
    groups.set(endpoint.collection, ids)
  }
  return groups
}

export function oppositeEndpoints(links, endpoints) {
  const keys = new Set(endpoints.map(endpointKey))
  return links.flatMap(({ endpointA, endpointB }) => {
    if (!endpointA || !endpointB) return []
    return [
      ...(keys.has(endpointKey(endpointA)) ? [endpointB] : []),
      ...(keys.has(endpointKey(endpointB)) ? [endpointA] : []),
    ]
  }).filter(endpoint => !keys.has(endpointKey(endpoint)))
}

export function recordIdentity(_id) {
  return {
    id: String(_id),
    ...(typeof _id === 'string' ? {} : { bsonId: EJSON.stringify(_id, { relaxed: false }) }),
  }
}

export function idKey(id) {
  return EJSON.stringify(id, { relaxed: false })
}

export async function findRelationships(db, endpoints, type, { session, projection = { endpointA: 1, endpointB: 1 } } = {}) {
  const groups = idsByCollection(endpoints)
  if (!groups.size) return []
  const filters = [...groups].flatMap(([collection, ids]) => ['endpointA', 'endpointB'].map(field => ({
    [`${field}.collection`]: collection,
    [`${field}.id`]: { $in: [...ids.values()] },
  })))
  return db.collection(relationshipCollection)
    .find({ ...(type && { type }), $or: filters }, { projection, promoteValues: false, session })
    .toArray()
}

export async function propertyOptions(db, session) {
  const buildings = await db.collection(buildingCollection)
    .find({}, { projection: { name: 1, address: 1 }, promoteValues: false, session })
    .sort({ name: 1, address: 1, _id: 1 })
    .toArray()
  const endpoints = buildings.map(({ _id }) => ({ collection: buildingCollection, id: _id }))
  const links = await findRelationships(db, endpoints, propertyRelationships.buildingUnit, { session })
  const unitIds = idsByCollection(oppositeEndpoints(links, endpoints)).get(unitCollection)
  const units = unitIds?.size ? await db.collection(unitCollection)
    .find({ _id: { $in: [...unitIds.values()] } }, { projection: { label: 1 }, promoteValues: false, session })
    .sort({ label: 1, _id: 1 })
    .toArray() : []
  return buildings.map((building, index) => {
    const linked = idsByCollection(oppositeEndpoints(links, [endpoints[index]])).get(unitCollection)
    return { ...building, units: units.filter(({ _id }) => linked?.has(endpointKey({ collection: unitCollection, id: _id }))) }
  })
}
