import { Field, FieldLabel } from '@ui-sdk/react/field'
import { Select, SelectContent, SelectTrigger, SelectValue } from '@ui-sdk/react/select'

export function recordHref(collection, item) {
  const query = new URLSearchParams({ collection, id: item.id })
  if (item.bsonId) query.set('bsonId', item.bsonId)
  return `/record?${query}`
}

export function PropertySelect({ label, optional, hideLabel, ...props }) {
  return (
    <Field className="property-select">
      <FieldLabel className={hideLabel ? 'visually-hidden' : undefined}>{label}{optional && <small>Optional</small>}</FieldLabel>
      <Select {...props}>
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="property-options" align="start" sideOffset={4} />
      </Select>
    </Field>
  )
}

export function buildingLabel({ name, address }, fallback) {
  return name && address ? `${name} · ${address}` : name || address || fallback
}
