import { useEffect, useState } from 'react'

export const productionBuild = import.meta.env.MODE === 'production'

export async function request(path, options) {
  if (productionBuild) {
    const { inventoryAuthorization } = await import('./firebase.jsx')
    const headers = new Headers(options?.headers)
    headers.set('Authorization', await inventoryAuthorization())
    options = { ...options, headers }
  }
  const response = await fetch(path, options)
  const data = await response.json()
  if (!response.ok) throw new Error(data.error)
  return data
}

export function useResource(path) {
  const [resource, setResource] = useState({ loading: true })
  useEffect(() => {
    const controller = new AbortController()
    request(path, { signal: controller.signal })
      .then(data => setResource({ data }))
      .catch(error => {
        if (!controller.signal.aborted) setResource({ error: error.message })
      })
    return () => controller.abort()
  }, [path])
  return resource
}
