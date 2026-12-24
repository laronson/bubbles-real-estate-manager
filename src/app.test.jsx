import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createAgent } from '@ui-sdk/react/agent'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const buildings = [
  { id: 'b1', _id: 'b1', name: 'Maple Court', address: '1420 Maple Street', units: [{ id: 'u1', label: 'Unit 1A' }] },
  { id: 'b2', _id: 'b2', name: 'Harbor House', address: '77 Harbor Road', units: [] },
]
const record = { _id: 'x1', description: 'Water heater', notes: 'Serviced yearly' }
const responses = {
  '/api/buildings': buildings,
  '/api/search': [{
    collection: 'appliances',
    items: Array.from({ length: 7 }, (_, i) => ({ id: `a${i}`, description: `Appliance ${i + 1}` })),
  }],
  '/api/contacts': [
    { id: 'c1', name: 'Dana Whitfield', roles: ['tenant'], phone: '555-010-0110', extension: '7', email: 'dana@example.com' },
    { id: 'c2', name: 'Sam Okafor', roles: ['plumber'] },
  ],
  '/api/receipts': {
    buildings,
    receipts: [{
      key: 'r1', id: 'r1', description: 'Lighting', receiptDate: '2026-11-10', amount: '12.50', currency: 'USD',
      receiptUrl: 'https://example.com/r1', buildingId: '', unitId: '', assignmentVersion: 1,
    }],
  },
  '/api/record': { data: record, editableFields: { description: record.description, notes: record.notes } },
  '/api/record/related': [],
}

const agent = createAgent({ allow: step => !step.confirm })
let root
let requests

beforeEach(() => {
  requests = []
  sessionStorage.clear()
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const { pathname } = new URL(url, window.location.origin)
    requests.push({ url, method: options?.method ?? 'GET', body: options?.body && JSON.parse(options.body) })
    if (options?.method === 'PATCH') {
      return Response.json({ assignments: requests.at(-1).body.changes })
    }
    return Response.json(responses[pathname])
  }))
})

afterEach(async () => {
  await act(async () => root.unmount())
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function openPage(path, { phone = true } = {}) {
  vi.stubGlobal('matchMedia', () => ({ matches: phone, addEventListener() {}, removeEventListener() {} }))
  window.history.pushState(null, '', path)
  document.body.innerHTML = '<div id="root"></div>'
  vi.resetModules()
  await act(async () => { ({ root } = await import('./main.jsx')) })
  return userEvent.setup()
}

function agentLabels() {
  const components = agent.snapshot().filter(entry => !entry.offPage && entry.component !== 'more')
  for (const entry of components) expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
  return components.map(entry => entry.label)
}

async function chooseHarborHouse(user) {
  await user.click(await screen.findByRole('combobox', { name: 'Building for Lighting, 2026-11-10' }))
  await user.click(await screen.findByRole('option', { name: /Harbor House/ }))
  await screen.findByText('1 unsaved receipt')
}

test.each([
  ['/?building=%22b1%22', 'Appliance 1', ['Refresh', 'Search', 'Show all 7 appliances', 'appliances']],
  ['/contacts', 'Dana Whitfield', ['Back', 'Refresh', 'Contact name', 'Contact role']],
  ['/receipts', 'Lighting', ['Back', 'Refresh', 'Cancel', 'Save', 'Building for Lighting, 2026-11-10']],
  ['/record?collection=appliances&id=x1', 'Serviced yearly', ['Back', 'Refresh', 'Add attribute', 'Edit notes', 'Record fields']],
])('an agent can find every control on %s', async (path, content, expected) => {
  await openPage(path)
  await screen.findByText(content)
  await waitFor(() => expect(agentLabels()).toEqual(expect.arrayContaining(expected)))
})

test('an agent can assign and save a receipt', async () => {
  await openPage('/receipts')
  await screen.findByText('Lighting')
  const { ref } = agent.snapshot().find(entry => !entry.offPage && entry.label === 'Building for Lighting, 2026-11-10')
  for (const step of [
    { ref, action: 'setValue', args: ['Harbor House · 77 Harbor Road'] },
    { ref: 'Save', action: 'press' },
  ]) {
    let result
    await act(async () => { result = await agent.act({ steps: [step] }) })
    expect(result.ok, result.error?.message).toBe(true)
  }
  await screen.findByText('Receipt assignments saved.')
  expect(requests.at(-1).body.changes).toEqual([
    { receiptId: 'r1', buildingId: 'b2', unitId: '', assignmentVersion: 1 },
  ])
})

test('a search runs from the page address and expands long lists', async () => {
  const user = await openPage('/?building=%22b1%22&unit=%22u1%22')
  expect(await screen.findByRole('heading', { name: 'Maple Court · Unit 1A' })).toBeTruthy()
  expect(screen.queryByText('Appliance 6')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Show all 7 appliances' }))
  expect(screen.getByText('Appliance 7')).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Show fewer appliances' }))
  expect(screen.queryByText('Appliance 6')).toBeNull()
})

test('a record links back to the last search', async () => {
  sessionStorage.setItem('last-inventory-search', '/?building=%22b1%22')
  await openPage('/record?collection=appliances&id=x1')
  const link = await screen.findByRole('link', { name: 'Browse inventory' })
  expect(link.getAttribute('href')).toBe('/?building=%22b1%22')
})

test('contacts are cards on a phone and a table on a computer', async () => {
  await openPage('/contacts')
  const cards = await screen.findByRole('list', { name: 'Contacts' })
  expect(within(cards).getByRole('link', { name: /555-010-0110/ }).getAttribute('href')).toBe('tel:555-010-0110;ext=7')
  expect(within(cards).getByRole('link', { name: /dana@example.com/ }).getAttribute('href')).toBe('mailto:dana@example.com')
  expect(screen.queryByRole('table')).toBeNull()

  await act(async () => root.unmount())
  await openPage('/contacts', { phone: false })
  expect(await screen.findByRole('table')).toBeTruthy()
  expect(screen.queryByRole('list', { name: 'Contacts' })).toBeNull()
})

test('leaving with unsaved receipts asks first', async () => {
  const back = vi.spyOn(window.history, 'back').mockImplementation(() => {})
  vi.spyOn(document, 'referrer', 'get').mockReturnValue(`${window.location.origin}/contacts`)
  const user = await openPage('/receipts')
  await chooseHarborHouse(user)

  await user.click(screen.getByRole('link', { name: 'Lighting' }))
  await user.click(await screen.findByRole('button', { name: 'Keep editing' }))
  expect(screen.getByText('1 unsaved receipt')).toBeTruthy()

  const backButton = screen.getByRole('button', { name: 'Back' })
  await user.click(backButton)
  expect(await screen.findByRole('alertdialog', { name: 'Leave without saving?' })).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Keep editing' }))
  expect(back).not.toHaveBeenCalled()
  await waitFor(() => expect(document.activeElement).toBe(backButton))

  await user.click(backButton)
  await user.click(await screen.findByRole('button', { name: 'Discard changes' }))
  await waitFor(() => expect(back).toHaveBeenCalledOnce())
})

test('an agent cannot discard changes without a person', async () => {
  const back = vi.spyOn(window.history, 'back').mockImplementation(() => {})
  vi.spyOn(document, 'referrer', 'get').mockReturnValue(`${window.location.origin}/contacts`)
  const user = await openPage('/receipts')
  await chooseHarborHouse(user)
  await user.click(screen.getByRole('button', { name: 'Back' }))
  await screen.findByRole('alertdialog')
  let result
  await act(async () => {
    result = await agent.act({ steps: [{ ref: 'Leave without saving?', action: 'press', args: ['Discard changes'] }] })
  })
  expect(result.ok).toBe(false)
  expect(back).not.toHaveBeenCalled()
})
