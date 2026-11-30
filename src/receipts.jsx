import { useRef, useState } from 'react'
import { Button } from '@ui-sdk/react/button'
import { request, useResource } from './api.js'
import { buildingLabel, PropertySelect, recordHref } from './inventory-ui.jsx'
import { LoadingStatus } from './loading-status.jsx'
import './receipts.css'

const receiptStatuses = { completed: 'Completed', scheduled: 'Scheduled', order_confirmed: 'Order confirmed' }

function receiptAmount({ amount, currency }) {
  const value = amount?.$numberDecimal ?? amount?.$numberDouble ?? amount?.$numberInt ?? amount?.$numberLong ?? amount
  return typeof value === 'string' || typeof value === 'number' ? [value, currency].filter(Boolean).join(' ') : '—'
}

export function ReceiptsPage() {
  const { data, error, loading } = useResource('/api/receipts')
  const [saved, setSaved] = useState(new Map())
  const [drafts, setDrafts] = useState(new Map())
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [notice, setNotice] = useState('')
  const statusRef = useRef(null)
  const actionsRef = useRef(null)
  const buildings = data?.buildings ?? []
  const buildingOptions = [
    { value: '', label: 'Unassigned' },
    ...buildings.map(building => ({ value: building.id, label: buildingLabel(building, building.id) })),
  ]

  function edit(receipt, assignment) {
    setSaveError('')
    setNotice('')
    setDrafts(current => {
      const next = new Map(current)
      const baseline = saved.get(receipt.key) ?? receipt
      if (assignment.buildingId === baseline.buildingId && assignment.unitId === baseline.unitId) {
        next.delete(receipt.key)
      } else {
        next.set(receipt.key, { ...assignment, assignmentVersion: baseline.assignmentVersion })
      }
      return next
    })
  }

  function finish(message) {
    setDrafts(new Map())
    setNotice(message)
    if (actionsRef.current?.contains(document.activeElement)) statusRef.current.focus()
  }

  function cancel() {
    setSaveError('')
    finish('Changes canceled.')
  }

  async function save() {
    if (saving || !drafts.size) return
    setSaving(true)
    setSaveError('')
    try {
      const { assignments } = await request('/api/receipts/assignments', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          changes: Array.from(drafts, ([receiptId, assignment]) => ({ receiptId, ...assignment })),
        }),
      })
      setSaved(current => new Map([...current, ...assignments.map(assignment => [assignment.receiptId, assignment])]))
      finish('Receipt assignments saved.')
    } catch (error) {
      setSaveError(error.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <section className="intro"><h1>Receipts</h1></section>
      <div className="receipt-toolbar">
        <p ref={statusRef} role="status" tabIndex={-1}>{drafts.size ? `${drafts.size} unsaved ${drafts.size === 1 ? 'receipt' : 'receipts'}` : notice}</p>
        <div className="receipt-actions" ref={actionsRef}>
          <Button type="button" className="receipt-cancel" disabled={!drafts.size || saving} onClick={cancel}>Cancel</Button>
          <Button type="button" disabled={!drafts.size} pendingAnnouncement="Saving receipt assignments" onClick={save}>Save</Button>
        </div>
      </div>
      {loading && <LoadingStatus>Loading receipts…</LoadingStatus>}
      {error && <p role="alert" className="error">{error}</p>}
      {data && (
        <>
          {saveError && <p role="alert" className="error">{saveError}</p>}
          <div className="panel inventory-table-scroll" role="region" aria-label="Receipts table" tabIndex={0}>
            <table className="inventory-table receipt-table">
              <caption className="visually-hidden">Receipt property assignments</caption>
              <thead><tr><th scope="col">Receipt</th><th scope="col">Date</th><th scope="col">Amount</th><th scope="col">Status</th><th scope="col">Building</th><th scope="col">Unit</th><th scope="col">Link</th></tr></thead>
              <tbody>
                {data.receipts.map(receipt => {
                  const baseline = saved.get(receipt.key) ?? receipt
                  const { buildingId, unitId } = drafts.get(receipt.key) ?? baseline
                  const building = buildings.find(option => option.id === buildingId)
                  const unitOptions = [
                    { value: '', label: 'Whole building' },
                    ...(building?.units ?? []).map(unit => ({ value: unit.id, label: unit.label || unit.id })),
                  ]
                  const name = receipt.description || receipt.id
                  const controlName = receipt.receiptDate ? `${name}, ${receipt.receiptDate}` : name
                  const amount = receiptAmount(receipt)
                  const status = receiptStatuses[receipt.paymentStatus]
                  const hasReceiptLink = typeof receipt.receiptUrl === 'string' && /^https?:\/\//i.test(receipt.receiptUrl)
                  return (
                    <tr key={receipt.key} className={drafts.has(receipt.key) ? 'receipt-edited' : undefined}>
                      <th scope="row">
                        <a href={recordHref('receipts', receipt)}>{name}</a>
                        <small className="receipt-mobile-details">
                          {receipt.receiptDate && <span>{receipt.receiptDate}</span>}
                          {amount !== '—' && <span>{amount}</span>}
                          {status && <span>{status}</span>}
                        </small>
                        {baseline.assignmentNeedsReview && !drafts.has(receipt.key) && (
                          <small className="receipt-review">Choose a new assignment to resolve the existing links.</small>
                        )}
                      </th>
                      <td>{receipt.receiptDate || '—'}</td>
                      <td>{amount}</td>
                      <td>{status || '—'}</td>
                      <td>
                        <PropertySelect hideLabel label={`Building for ${controlName}`} value={buildingId} items={buildingOptions}
                          disabled={saving || !buildings.length} onValueChange={value => {
                            const next = value ?? ''
                            if (next !== buildingId) edit(receipt, { buildingId: next, unitId: '' })
                          }} />
                      </td>
                      <td>
                        <PropertySelect hideLabel label={`Unit for ${controlName}`} value={building ? unitId : null}
                          placeholder="Select a building first" items={unitOptions} disabled={saving || !building?.units.length}
                          onValueChange={value => edit(receipt, { buildingId, unitId: value ?? '' })} />
                      </td>
                      <td>
                        {hasReceiptLink ? (
                          <a href={receipt.receiptUrl} target="_blank" rel="noopener noreferrer"
                            aria-label={`link to receipt for ${controlName} (opens in a new tab)`}>link</a>
                        ) : '—'}
                      </td>
                    </tr>
                  )
                })}
                {data.receipts.length === 0 && <tr><td colSpan={7}>No receipts found.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  )
}
