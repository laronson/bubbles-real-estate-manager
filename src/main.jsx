import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Button } from '@ui-sdk/react/button'
import { DatePicker, DatePickerContent, DatePickerInput, DatePickerTrigger } from '@ui-sdk/react/date-picker'
import { Drawer, DrawerBackdrop, DrawerClose, DrawerContent, DrawerTitle, DrawerTrigger } from '@ui-sdk/react/drawer'
import { Field, FieldLabel } from '@ui-sdk/react/field'
import { Input } from '@ui-sdk/react/input'
import {
  ScrollArea, ScrollAreaContent, ScrollAreaScrollbar, ScrollAreaThumb, ScrollAreaViewport,
} from '@ui-sdk/react/scroll-area'
import { Textarea } from '@ui-sdk/react/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/react/tooltip'
import { productionBuild, request, useResource } from './api.js'
import { buildingLabel, PropertySelect, recordHref } from './inventory-ui.jsx'
import { LoadingStatus } from './loading-status.jsx'
import { usePhoneLayout } from './phone.js'
import '@ui-sdk/core/web.css'
import './styles.css'
import { ReceiptsPage } from './receipts.jsx'
import { confirmLeave, UnsavedChangesDialog } from './unsaved-changes.jsx'

const newAttribute = Symbol('new attribute')
const lastSearchKey = 'last-inventory-search'
const FirebaseAccess = productionBuild ? lazy(() => import('./firebase.jsx')) : null

function Mark() {
  return (
    <span className="mark" aria-hidden="true">
      <i /><i /><i />
    </span>
  )
}

function ScrollableRows({ as: List, label, className = '', visibleRowLimit = 5, children }) {
  const listRef = useRef(null)
  const viewportRef = useRef(null)
  const canScroll = children.length > visibleRowLimit

  useLayoutEffect(() => {
    const viewport = viewportRef.current
    if (!canScroll) {
      viewport.style.removeProperty('max-height')
      return
    }

    const visibleRows = Array.from(listRef.current.children).slice(0, visibleRowLimit)
    function updateHeight() {
      const height = visibleRows.reduce((sum, row) => sum + row.getBoundingClientRect().height, 0)
      viewport.style.maxHeight = `${height}px`
    }

    updateHeight()
    const observer = new ResizeObserver(updateHeight)
    visibleRows.forEach(row => observer.observe(row, { box: 'border-box' }))
    return () => observer.disconnect()
  }, [canScroll, visibleRowLimit, children])

  return (
    <ScrollArea className="row-scroll-area" type="auto">
      <ScrollAreaViewport ref={viewportRef} className={canScroll ? 'scrollable-rows' : undefined}
        role={canScroll ? 'region' : 'group'} aria-label={label}
        tabIndex={canScroll ? 0 : undefined}>
        <ScrollAreaContent ref={listRef} render={<List />} className={className}>
          {children}
        </ScrollAreaContent>
      </ScrollAreaViewport>
      {canScroll && <ScrollAreaScrollbar orientation="vertical"><ScrollAreaThumb /></ScrollAreaScrollbar>}
    </ScrollArea>
  )
}

function CollectionList({ collection, items }) {
  const phone = usePhoneLayout()
  const [expanded, setExpanded] = useState(false)
  const canExpand = phone && items.length > 5
  const visibleItems = canExpand && !expanded ? items.slice(0, 5) : items
  return (
    <section className="panel collection">
      <h3>{collection}<small>{items.length}</small></h3>
      <ScrollableRows as="ul" label={collection} visibleRowLimit={phone ? Infinity : 5}>
        {visibleItems.map(item => (
          <li key={item.bsonId ?? item.id}>
            <Button render={<a href={recordHref(collection, item)} />}>{item.description ?? item.id}</Button>
          </li>
        ))}
      </ScrollableRows>
      {canExpand && (
        <Button className="collection-toggle" aria-expanded={expanded}
          onClick={() => setExpanded(current => !current)}>
          {expanded ? 'Show fewer' : `Show all ${items.length}`}{' '}
          <span className="visually-hidden">{collection}</span>
        </Button>
      )}
    </section>
  )
}

function CollectionLists({ groups }) {
  return (
    <div className="collections">
      {groups.map(({ collection, items }) => <CollectionList key={collection} collection={collection} items={items} />)}
    </div>
  )
}

function SearchPage() {
  const buildings = useResource('/api/buildings')
  const [linkedSearch] = useState(() => new URLSearchParams(window.location.search))
  const [selectedBuildingId, setSelectedBuildingId] = useState(linkedSearch.get('building'))
  const [unitId, setUnitId] = useState(linkedSearch.get('unit') ?? '')
  const [results, setResults] = useState(null)
  const buildingKey = item => item.bsonId ?? JSON.stringify(item._id)
  const unitKey = item => item.bsonId ?? JSON.stringify(item.id)
  const onlyBuildingId = buildings.data?.length === 1 ? buildingKey(buildings.data[0]) : ''
  const building = buildings.data?.find(item => buildingKey(item) === (selectedBuildingId ?? onlyBuildingId))
  const buildingId = building ? buildingKey(building) : ''
  const unit = building?.units?.find(item => unitKey(item) === unitId)
  const scope = unit ? `${building.name || building.address} · ${unit.label}` : building?.name || building?.address
  const buildingOptions = (buildings.data ?? []).map(item => ({
    value: buildingKey(item),
    label: buildingLabel(item, String(item._id)),
  }))
  const unitOptions = [{ value: '', label: 'Whole building' }, ...(building?.units ?? []).map(item => ({
    value: unitKey(item),
    label: item.label,
  }))]

  useEffect(() => {
    if (buildings.data && linkedSearch.has('building')) search()
  }, [buildings.data])

  async function search(event) {
    event?.preventDefault()
    if (!buildingId || results?.loading) return
    setResults({ loading: true })
    const pageQuery = new URLSearchParams({ building: buildingId })
    if (unit) pageQuery.set('unit', unitId)
    window.history.replaceState(null, '', `/?${pageQuery}`)
    sessionStorage.setItem(lastSearchKey, `/?${pageQuery}`)
    try {
      const query = new URLSearchParams({ buildingId: String(building._id) })
      if (building.bsonId) query.set('buildingBsonId', building.bsonId)
      if (unit) {
        query.set('unitId', String(unit.id))
        if (unit.bsonId) query.set('unitBsonId', unit.bsonId)
      }
      setResults({ groups: await request(`/api/search?${query}`) })
    } catch (error) {
      setResults({ error: error.message })
    }
  }

  return (
    <>
      <section className="intro">
        <h1>Browse inventory</h1>
        <p>Find records for a building or an individual unit.</p>
      </section>

      <form className="panel search" onSubmit={search} aria-label="Inventory search">
        <PropertySelect label="Building" name="buildingId" required value={buildingId || null}
          placeholder={buildings.loading ? 'Loading buildings…' : 'Select a building'}
          items={buildings.data?.length ? [{ value: '', label: 'Select a building' }, ...buildingOptions] : []}
          disabled={!buildings.data?.length || results?.loading} onValueChange={value => {
            setSelectedBuildingId(value ?? '')
            setUnitId('')
            setResults(null)
          }} />
        <PropertySelect label="Unit" optional name="unitId" value={unitId} items={unitOptions}
          disabled={!building?.units?.length || results?.loading} onValueChange={value => {
            setUnitId(value ?? '')
            setResults(null)
          }} />
        <Button type="submit" disabled={!buildingId || results?.loading}>
          {results?.loading ? 'Searching…' : 'Search'}
        </Button>
      </form>

      {buildings.error && <p className="error" role="alert">{buildings.error}</p>}
      {buildings.data?.length === 0 && <p role="status">No buildings found.</p>}
      {results?.error && <p className="error" role="alert">{results.error}</p>}
      {results?.loading && <LoadingStatus className="feedback">Searching inventory…</LoadingStatus>}
      {results?.groups && (
        <section className="results" aria-labelledby="results-heading" aria-live="polite">
          <h2 id="results-heading">{scope}</h2>
          {results.groups.length === 0 && <p className="panel feedback">No records found.</p>}
          <CollectionLists groups={results.groups} />
        </section>
      )}
    </>
  )
}

function RecordFieldEditor({ name, editText, date, recordUrl, onSave, onCancel }) {
  const adding = name === undefined
  const isDate = typeof date === 'string'
  const [draftName, setDraftName] = useState('')
  const [draft, setDraft] = useState(editText ?? '')
  const [calendarOpen, setCalendarOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  async function save(event) {
    event.preventDefault()
    if (saving) return
    const fieldName = adding ? draftName.trim() : name
    if (!fieldName) {
      setError('Enter an attribute name.')
      return
    }
    const text = isDate ? new FormData(event.currentTarget).get('calendarDate') : draft
    setSaving(true)
    setError(null)
    try {
      const field = await request(recordUrl, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: fieldName,
          original: editText ?? null,
          text,
          ...(isDate && { calendarDate: true }),
        }),
      })
      onSave(fieldName, field)
    } catch (error) {
      setError(error.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className={adding ? 'field-add-row' : undefined} onSubmit={save} onKeyDown={event => {
      if (event.key === 'Escape' && !event.defaultPrevented && !calendarOpen && !saving) onCancel()
    }}>
      {adding && (
        <Field>
          <FieldLabel className="visually-hidden">Attribute name</FieldLabel>
          <Input placeholder="Attribute name" value={draftName}
            autoFocus required readOnly={saving} onValueChange={setDraftName} />
        </Field>
      )}
      <div className="field-editor field-editor-active">
        <Field>
          <FieldLabel className="visually-hidden">{adding ? 'Attribute value' : `Edit ${name}`}</FieldLabel>
          {isDate ? (
            <DatePicker name="calendarDate" defaultValue={date} required disabled={saving}
              timeZone="America/New_York" open={calendarOpen} onOpenChange={setCalendarOpen}>
              <DatePickerInput autoFocus />
              <DatePickerTrigger aria-label={`Choose date for ${name}`} />
              <DatePickerContent sideOffset={4} />
            </DatePicker>
          ) : (
            <Textarea placeholder={adding ? 'Attribute value' : undefined} value={draft}
              rows={1} autoResize autoFocus={!adding} readOnly={saving}
              onValueChange={setDraft} />
          )}
        </Field>
        <div className="field-actions">
          <Button type="button" className="field-cancel"
            aria-label={adding ? 'Cancel adding attribute' : `Cancel editing ${name}`}
            disabled={saving} onClick={onCancel}>Cancel</Button>
          <Button type="submit" className="field-save" aria-label={adding ? 'Save new attribute' : `Save ${name}`}
            disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </Button>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
      </div>
    </form>
  )
}

function AttributeButton({ label, className, disabled, onClick, children }) {
  return (
    <Tooltip type="label">
      <TooltipTrigger render={<Button className={className} disabled={disabled} onClick={onClick} />}>
        <span aria-hidden="true">{children}</span>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

function RecordField({ name, value, onEdit, children }) {
  const number = value?.$numberInt ?? value?.$numberDouble ?? value?.$numberLong ?? value?.$numberDecimal
  const display = typeof value === 'string' ? value : number ?? <pre>{JSON.stringify(value, null, 2)}</pre>
  return (
    <div>
      <dt>{name}</dt>
      <dd>
        {children ?? (onEdit ? (
          <div className="field-editor">
            <div>{display}</div>
            <AttributeButton className="field-edit" label={`Edit ${name}`} onClick={onEdit}>✎</AttributeButton>
          </div>
        ) : display)}
      </dd>
    </div>
  )
}

function RelatedRecords() {
  const { data: groups, error, loading } = useResource(`/api/record/related${window.location.search}`)
  return (
    <section className="results" aria-labelledby="related-records-heading" aria-live="polite">
      <h2 id="related-records-heading">Related records</h2>
      {loading && <LoadingStatus>Loading related records…</LoadingStatus>}
      {error && <p className="error" role="alert">Could not load related records.</p>}
      {groups?.length === 0 && <p className="panel feedback">No related records found.</p>}
      {groups?.length > 0 && <CollectionLists groups={groups} />}
    </section>
  )
}

function RecordPage() {
  const phone = usePhoneLayout()
  const query = new URLSearchParams(window.location.search)
  const collection = query.get('collection')
  const recordUrl = `/api/record?${query}`
  query.set('edit', '1')
  const { data: record, error, loading } = useResource(`/api/record?${query}`)
  const [savedFields, setSavedFields] = useState({})
  const [editingField, setEditingField] = useState(null)
  const data = record?.data

  function saveField(name, field) {
    setSavedFields(fields => ({ ...fields, [name]: field }))
    setEditingField(null)
  }

  function cancelEdit() {
    setEditingField(null)
  }

  return (
    <>
      <Button className="back" render={<a href={sessionStorage.getItem(lastSearchKey) ?? '/'} />}>Browse inventory</Button>
      <section className="intro">
        <h1>{data ? (savedFields.description?.value ?? data.description ?? query.get('id')) : 'Record details'}</h1>
        {collection && <p>{collection}</p>}
      </section>
      {loading && <LoadingStatus>Loading record…</LoadingStatus>}
      {error && <p className="error" role="alert">{error}</p>}
      {data && (
        <>
          <div className="fields-toolbar">
            <AttributeButton className="field-add" label="Add attribute"
              disabled={editingField !== null} onClick={() => setEditingField(newAttribute)}>+</AttributeButton>
          </div>
          <div className="panel">
            <ScrollableRows as="dl" label="Record fields" className="fields" visibleRowLimit={phone ? Infinity : 10}>
              {[...new Set([...Object.keys(data), ...Object.keys(savedFields)])].map(name => {
                const saved = Object.hasOwn(savedFields, name) ? savedFields[name] : null
                const initialText = Object.hasOwn(record.editableFields, name) ? record.editableFields[name] : undefined
                const editText = saved ? saved.editText : initialText
                const canStartEditing = editingField === null && editText !== undefined
                return (
                  <RecordField key={name} name={name} value={saved ? saved.value : data[name]}
                    onEdit={canStartEditing ? () => setEditingField(name) : undefined}>
                    {editingField === name ? (
                      <RecordFieldEditor name={name} editText={editText} recordUrl={recordUrl}
                        date={saved ? saved.date : record.dateFields?.[name]}
                        onSave={saveField} onCancel={cancelEdit} />
                    ) : null}
                  </RecordField>
                )
              })}
            </ScrollableRows>
            {editingField === newAttribute && (
              <RecordFieldEditor recordUrl={recordUrl} onSave={saveField} onCancel={cancelEdit} />
            )}
          </div>
          <RelatedRecords />
        </>
      )}
    </>
  )
}

function contactName(contact) {
  return contact.name || contact.description || contact.id
}

function PhoneLink({ contact: { phone, extension }, children }) {
  return <a href={`tel:${phone}${extension ? `;ext=${extension}` : ''}`}>{children}{phone}{extension && ` ext. ${extension}`}</a>
}

function ContactCards({ contacts }) {
  return (
    <ul className="cards" aria-label="Contacts">
      {contacts.map(contact => (
        <li className="panel card" key={contact.bsonId ?? contact.id}>
          <h2><a href={recordHref('contacts', contact)}>{contactName(contact)}</a></h2>
          {contact.roles?.length > 0 && <p>{contact.roles.join(', ')}</p>}
          {contact.organization && <p>{contact.organization}</p>}
          {(contact.phone || contact.email) && (
            <div className="contact-links">
              {contact.phone && <PhoneLink contact={contact}><span>Phone</span></PhoneLink>}
              {contact.email && <a href={`mailto:${contact.email}`}><span>Email</span>{contact.email}</a>}
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}

function ContactsPage() {
  const phone = usePhoneLayout()
  const { data: contacts, error, loading } = useResource('/api/contacts')
  const [nameQuery, setNameQuery] = useState('')
  const [selectedRole, setSelectedRole] = useState('')
  const roles = [...new Set((contacts ?? []).flatMap(contact => contact.roles ?? []))]
    .filter(role => typeof role === 'string' && role.trim())
    .sort((a, b) => a.localeCompare(b))
  const roleOptions = [
    { value: '', label: 'All roles' },
    ...roles.map(role => ({ value: role, label: role })),
  ]
  const matchingContacts = (contacts ?? []).filter(contact => {
    return contactName(contact).toLocaleLowerCase().includes(nameQuery.trim().toLocaleLowerCase()) &&
      (!selectedRole || (contact.roles ?? []).includes(selectedRole))
  })

  const emptyMessage = contacts?.length ? 'No contacts match these filters.' : 'No contacts found.'

  return (
    <>
      <section className="intro"><h1>Contacts</h1></section>
      <div className="panel contact-filters">
        <Field>
          <FieldLabel>Contact name</FieldLabel>
          <Input type="search" placeholder="Search names" value={nameQuery} onValueChange={setNameQuery} />
        </Field>
        <PropertySelect label="Contact role" value={selectedRole} items={roleOptions}
          disabled={loading || !!error} onValueChange={value => setSelectedRole(value ?? '')} />
      </div>
      {loading && <LoadingStatus>Loading contacts…</LoadingStatus>}
      {error && <p role="alert" className="error">{error}</p>}
      {contacts && (
        <>
          <p className="contact-count" role="status">{matchingContacts.length} {matchingContacts.length === 1 ? 'contact' : 'contacts'}</p>
          {phone ? (
            matchingContacts.length
              ? <ContactCards contacts={matchingContacts} />
              : <p className="panel feedback">{emptyMessage}</p>
          ) : (
            <div className="panel inventory-table-scroll" role="region" aria-label="Contacts table" tabIndex={0}>
              <table className="inventory-table">
                <caption className="visually-hidden">Contacts matching name and role filters</caption>
                <thead><tr><th scope="col">Name</th><th scope="col">Role</th><th scope="col">Organization</th><th scope="col">Email</th><th scope="col">Phone</th></tr></thead>
                <tbody>
                  {matchingContacts.map(contact => (
                    <tr key={contact.bsonId ?? contact.id}>
                      <th scope="row">
                        <a className="contact-name" href={recordHref('contacts', contact)}>
                          {contactName(contact)}
                        </a>
                      </th>
                      <td>{contact.roles?.join(', ') || '—'}</td>
                      <td>{contact.organization || '—'}</td>
                      <td>{contact.email ? <a href={`mailto:${contact.email}`}>{contact.email}</a> : '—'}</td>
                      <td>{contact.phone ? <PhoneLink contact={contact} /> : '—'}</td>
                    </tr>
                  ))}
                  {matchingContacts.length === 0 && (
                    <tr><td colSpan={5}>{emptyMessage}</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </>
  )
}

const pathname = window.location.pathname.replace(/\/$/, '') || '/'
const pages = { '/': <SearchPage />, '/contacts': <ContactsPage />, '/receipts': <ReceiptsPage />, '/record': <RecordPage /> }
const page = pages[pathname] ?? pages['/']

async function goBack() {
  if (!await confirmLeave()) return
  const previous = document.referrer ? new URL(document.referrer) : null
  // Firebase's sign-in page is on this domain too, and going back to it would restart sign-in.
  const inApp = previous?.origin === window.location.origin && !previous.pathname.startsWith('/__/')
  if (inApp && window.history.length > 1) window.history.back()
  else window.location.assign('/')
}

async function refresh() {
  if (await confirmLeave()) window.location.reload()
}

function HeaderActions() {
  return (
    <div className="header-actions">
      {page !== pages['/'] && (
        <Button className="header-button" aria-label="Back" onClick={() => { goBack() }}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
        </Button>
      )}
      <Button className="header-button" aria-label="Refresh" onClick={() => { refresh() }}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12a7 7 0 1 1-2.05-4.95L19 9.1M19 4.5v4.6h-4.6" /></svg>
      </Button>
    </div>
  )
}

function Account({ account, onSignedOut }) {
  const [error, setError] = useState('')

  async function signOut() {
    if (!await confirmLeave()) return
    setError('')
    try {
      await account.signOut()
      onSignedOut()
    } catch {
      setError('Could not sign out. Try again.')
    }
  }

  return (
    <div className="nav-account">
      <p>{account.email}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <Button onClick={signOut} pendingAnnouncement="Signing out">Sign out</Button>
    </div>
  )
}

function Navigation({ account }) {
  const [open, setOpen] = useState(false)
  return (
    <Drawer side="left" preventEdgeSwipe open={open} onOpenChange={setOpen}>
      <DrawerTrigger className="header-button nav-trigger" aria-label="Open navigation">
        <span aria-hidden="true"><i /><i /><i /></span>
      </DrawerTrigger>
      <DrawerBackdrop />
      <DrawerContent className="nav-drawer">
        <div className="nav-heading">
          <DrawerTitle>Navigation</DrawerTitle>
          <DrawerClose aria-label="Close navigation">×</DrawerClose>
        </div>
        <nav aria-label="Main navigation">
          <a href="/" aria-current={pathname === '/' ? 'page' : undefined}>Building search</a>
          <a href="/contacts" aria-current={pathname === '/contacts' ? 'page' : undefined}>Contacts</a>
          <a href="/receipts" aria-current={pathname === '/receipts' ? 'page' : undefined}>Receipts</a>
        </nav>
        {account && <Account account={account} onSignedOut={() => setOpen(false)} />}
      </DrawerContent>
    </Drawer>
  )
}

function App() {
  const [account, setAccount] = useState(null)
  return (
    <>
      <header>
        <div className="shell site-bar">
          <Navigation account={account} />
          <Button className="brand" render={<a href="/" />}><Mark /><span>Property Inventory</span></Button>
          <HeaderActions />
        </div>
      </header>
      <main className="shell">
        {productionBuild ? (
          <Suspense fallback={<LoadingStatus>Loading sign-in…</LoadingStatus>}>
            <FirebaseAccess onAccountChange={setAccount}>{page}</FirebaseAccess>
          </Suspense>
        ) : page}
      </main>
      <UnsavedChangesDialog />
    </>
  )
}

export const root = createRoot(document.getElementById('root'))
root.render(<App />)
