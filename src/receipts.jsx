import { useRef, useState } from 'react'
import { Button } from '@ui-sdk/react/button'
import { request, useResource } from './api.js'
import { buildingLabel, PropertySelect, recordHref } from './inventory-ui.jsx'
import { usePhoneLayout } from './phone.js'
import { useUnsavedChangesWarning } from './unsaved-changes.js'
import './receipts.css'

const reviewMessage = 'Choose a new assignment to resolve the existing links.'

function receiptAmount({ amount, currency }) {
  const value = amount?.$numberDecimal ?? amount?.$numberDouble ?? amount?.$numberInt ?? amount?.$numberLong ?? amount
  return typeof value === 'string' || typeof value === 'number' ? [value, currency].filter(Boolean).join(' ') : '—'
}

function ReceiptLink({ receipt, name, className, fallback = null, children }) {
  if (typeof receipt.receiptUrl !== 'string' || !/^https?:\/\//i.test(receipt.receiptUrl)) return fallback
  return (
    <a className={className} href={receipt.receiptUrl} target="_blank" rel="noopener noreferrer"
      aria-label={`${children}, ${name} (opens in a new tab)`}>{children}</a>
  )
}

export function ReceiptsPage() {
  const phone = usePhoneLayout()
  const { data, error, loading } = useResource('/api/receipts')
  const [saved, setSaved] = useState(new Map())
  const [drafts, setDrafts] = useState(new Map())
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [notice, setNotice] = useState(null)
  const statusRef = useRef(null)
  const actionsRef = useRef(null)
  const progress = loading ? 'Loading receipts…' : saving ? 'Saving receipt assignments…' : ''
  const feedback = progress || (drafts.size
    ? `${drafts.size} unsaved ${drafts.size === 1 ? 'receipt' : 'receipts'}`
    : notice?.message)
  const buildings = data?.buildings ?? []
  const buildingOptions = [
    { value: '', label: 'Unassigned' },
    ...buildings.map(building => ({ value: building.id, label: buildingLabel(building, building.id) })),
  ]

  useUnsavedChangesWarning(drafts.size
    ? `Leave without saving ${drafts.size} changed ${drafts.size === 1 ? 'receipt' : 'receipts'}?`
    : '')

  function edit(receipt, assignment) {
    setSaveError('')
    setNotice(null)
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

  function finish(message, kind) {
    setDrafts(new Map())
    setNotice({ message, kind })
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
      finish('Receipt assignments saved.', 'saved')
    } catch (error) {
      setSaveError(error.message)
    } finally {
      setSaving(false)
    }
  }

  function receiptView(receipt) {
    const baseline = saved.get(receipt.key) ?? receipt
    const edited = drafts.has(receipt.key)
    const { buildingId, unitId } = drafts.get(receipt.key) ?? baseline
    const building = buildings.find(option => option.id === buildingId)
    const unitOptions = [
      { value: '', label: 'Whole building' },
      ...(building?.units ?? []).map(unit => ({ value: unit.id, label: unit.label || unit.id })),
    ]
    const name = receipt.description || receipt.id
    const controlName = receipt.receiptDate ? `${name}, ${receipt.receiptDate}` : name
    return {
      name,
      controlName,
      edited,
      amount: receiptAmount(receipt),
      needsReview: baseline.assignmentNeedsReview && !edited,
      buildingSelect: (
        <PropertySelect hideLabel label={`Building for ${controlName}`} value={buildingId} items={buildingOptions}
          disabled={saving || !buildings.length} onValueChange={value => {
            const next = value ?? ''
            if (next !== buildingId) edit(receipt, { buildingId: next, unitId: '' })
          }} />
      ),
      unitSelect: (
        <PropertySelect hideLabel label={`Unit for ${controlName}`} value={building ? unitId : null}
          placeholder="Select a building first" items={unitOptions} disabled={saving || !building?.units.length}
          onValueChange={value => edit(receipt, { buildingId, unitId: value ?? '' })} />
      ),
    }
  }

  return (
    <>
      <section className="intro"><h1>Receipts</h1></section>
      <div className="receipt-toolbar">
        <p ref={statusRef} className="receipt-feedback" role="status" tabIndex={-1}
          data-state={progress ? 'pending' : notice?.kind}>
          {(progress || notice?.kind === 'saved') && <span className="receipt-feedback-icon" aria-hidden="true" />}
          {feedback}
        </p>
        <div className="receipt-actions" ref={actionsRef}>
          <Button type="button" className="receipt-cancel" disabled={!drafts.size || saving} onClick={cancel}>Cancel</Button>
          <Button type="button" disabled={!drafts.size} pendingAnnouncement="" onClick={save}>Save</Button>
        </div>
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      {data && (
        <>
          {saveError && <p role="alert" className="error">{saveError}</p>}
          {phone ? (
            <ul className="cards" aria-label="Receipts">
              {data.receipts.map(receipt => {
                const { name, controlName, amount, needsReview, edited, buildingSelect, unitSelect } = receiptView(receipt)
                return (
                  <li key={receipt.key} className={`panel card${edited ? ' receipt-edited' : ''}`}>
                    <h2><a href={recordHref('receipts', receipt)}>{name}</a></h2>
                    <p className="receipt-summary">
                      <span>{receipt.receiptDate || 'No date'}</span>
                      <span>{amount === '—' ? 'No amount' : amount}</span>
                    </p>
                    {needsReview && <p className="receipt-review">{reviewMessage}</p>}
                    {buildingSelect}
                    {unitSelect}
                    <ReceiptLink className="receipt-open" receipt={receipt} name={controlName}>View receipt</ReceiptLink>
                  </li>
                )
              })}
            </ul>
          ) : (
            <div className="panel inventory-table-scroll" role="region" aria-label="Receipts table" tabIndex={0}>
              <table className="inventory-table receipt-table">
                <caption className="visually-hidden">Receipt property assignments</caption>
                <thead><tr><th scope="col">Receipt</th><th scope="col">Date</th><th scope="col">Amount</th><th scope="col">Link</th><th scope="col">Building</th><th scope="col">Unit</th></tr></thead>
                <tbody>
                  {data.receipts.map(receipt => {
                    const { name, controlName, amount, needsReview, edited, buildingSelect, unitSelect } = receiptView(receipt)
                    return (
                      <tr key={receipt.key} className={edited ? 'receipt-edited' : undefined}>
                        <th scope="row">
                          <a href={recordHref('receipts', receipt)}>{name}</a>
                          {needsReview && <small className="receipt-review">{reviewMessage}</small>}
                        </th>
                        <td>{receipt.receiptDate || '—'}</td>
                        <td>{amount}</td>
                        <td><ReceiptLink receipt={receipt} name={controlName} fallback="—">link</ReceiptLink></td>
                        <td>{buildingSelect}</td>
                        <td>{unitSelect}</td>
                      </tr>
                    )
                  })}
                  {data.receipts.length === 0 && <tr><td colSpan={6}>No receipts found.</td></tr>}
                </tbody>
              </table>
            </div>
          )}
          {phone && data.receipts.length === 0 && <p className="panel feedback">No receipts found.</p>}
        </>
      )}
    </>
  )
}
