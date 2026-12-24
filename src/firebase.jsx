import { useEffect, useState } from 'react'
import { Button } from '@ui-sdk/react/button'
import { initializeApp } from 'firebase/app'
import { getAuth, getRedirectResult, GoogleAuthProvider, onAuthStateChanged, signInWithRedirect, signOut } from 'firebase/auth'
import { LoadingStatus } from './loading-status.jsx'

let auth

function inventoryAuth() {
  const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID
  const apiKey = import.meta.env.VITE_FIREBASE_API_KEY
  if (!projectId || !apiKey) throw new Error('Could not load sign-in settings.')
  // The server passes Firebase's sign-in pages through this domain (server/auth-proxy.js).
  auth ??= getAuth(initializeApp({ projectId, apiKey, authDomain: window.location.host }))
  return auth
}

export async function inventoryAuthorization() {
  const auth = inventoryAuth()
  const token = await auth.currentUser?.getIdToken()
  if (!token) throw new Error('Sign in to access the inventory.')
  return `Bearer ${token}`
}

export default function FirebaseAccess({ onAccountChange, children }) {
  const [session, setSession] = useState({ loading: true })
  const [actionError, setActionError] = useState('')

  useEffect(() => {
    let mounted = true
    let unsubscribe
    let controller

    Promise.resolve().then(inventoryAuth).then(auth => {
      if (!mounted) return
      unsubscribe = onAuthStateChanged(auth, async user => {
        controller?.abort()
        if (!user) {
          setSession({ auth })
          return
        }

        controller = new AbortController()
        const { signal } = controller
        setSession({ loading: true })
        try {
          const token = await user.getIdToken()
          const response = await fetch('/api/access', {
            signal,
            headers: { Authorization: `Bearer ${token}` },
          })
          if (signal.aborted) return
          if (response.status === 403) {
            setSession({ auth, user, error: 'This Google account does not have inventory access.' })
          } else if (response.ok) {
            setSession({ auth, user, authorized: true })
          } else {
            setSession({ auth, user, retry: true, error: 'Could not verify inventory access.' })
          }
        } catch {
          if (!signal.aborted) {
            setSession({ auth, user, retry: true, error: 'Could not reach the inventory. Check your connection.' })
          }
        }
      })
      getRedirectResult(auth).catch(() => {
        if (mounted) setActionError('Could not sign in. Try again.')
      })
    }).catch(() => {
      if (mounted) setSession({ retry: true, error: 'Could not start Google sign-in.' })
    })

    return () => {
      mounted = false
      unsubscribe?.()
      controller?.abort()
    }
  }, [])

  async function changeAccount() {
    setActionError('')
    try {
      if (session.user) {
        await signOut(session.auth)
      } else {
        const provider = new GoogleAuthProvider()
        provider.setCustomParameters({ prompt: 'select_account' })
        await signInWithRedirect(session.auth, provider)
      }
    } catch {
      setActionError(session.user ? 'Could not sign out. Try again.' : 'Could not sign in. Try again.')
    }
  }

  const { auth: sessionAuth, user, authorized } = session
  useEffect(() => {
    if (!authorized) return
    onAccountChange({ email: user.email, signOut: () => signOut(sessionAuth) })
    return () => onAccountChange(null)
  }, [sessionAuth, user, authorized, onAccountChange])

  if (session.loading) return <LoadingStatus>Checking inventory access…</LoadingStatus>

  if (authorized) return children

  return (
    <>
      <section className="intro"><h1>Property Inventory</h1></section>
      <div className="inventory-account">
        {session.user && <p>{session.user.email}</p>}
        {(session.error || actionError) && <p className="error" role="alert">{actionError || session.error}</p>}
        {session.retry && <Button onClick={() => window.location.reload()}>Try again</Button>}
        {session.auth && (
          <Button onClick={changeAccount} pendingAnnouncement={session.user ? 'Signing out' : 'Signing in'}>
            {session.user ? 'Sign out' : 'Sign in with Google'}
          </Button>
        )}
      </div>
    </>
  )
}
