export function parseAllowedInventoryUids(value) {
  const uids = typeof value === 'string' ? value.split(',').map(uid => uid.trim()) : []
  if (!uids.length || uids.some(uid => !uid || uid.length > 128 || /\s|\*/.test(uid))) {
    throw new Error('Set INVENTORY_ALLOWED_UIDS to a comma-separated list of approved Firebase user IDs.')
  }
  return new Set(uids)
}

export function requireInventoryAccess(verifyIdToken, allowedUids) {
  if (!(allowedUids instanceof Set) || !allowedUids.size) {
    throw new Error('Inventory access requires an explicit Firebase user allowlist.')
  }
  const approved = new Set(allowedUids)
  return async (req, res, next) => {
    const token = /^Bearer (\S+)$/i.exec(req.get('authorization') ?? '')?.[1]
    if (!token) return res.status(401).json({ error: 'Sign in to access the inventory.' })

    let claims
    try {
      claims = await verifyIdToken(token)
    } catch {
      return res.status(401).json({ error: 'Your sign-in expired. Sign in again.' })
    }

    if (claims?.firebase?.sign_in_provider === 'google.com' &&
        claims.email_verified === true && typeof claims.email === 'string' && claims.email.trim() &&
        typeof claims.uid === 'string' && approved.has(claims.uid)) {
      return next()
    }
    return res.status(403).json({ error: 'This Google account does not have inventory access.' })
  }
}
