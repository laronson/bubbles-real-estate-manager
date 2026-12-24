import { useEffect } from 'react'

let warning = ''
let leaving = false

// iPhone doesn't show the browser's own unsaved changes prompt, so in-app links and buttons ask here.
export function confirmLeave() {
  if (!warning) return true
  leaving = window.confirm(warning)
  if (leaving) setTimeout(() => { leaving = false }, 1000)
  return leaving
}

function onLinkClick(event) {
  const link = event.target.closest?.('a[href]')
  const newTab = event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
  if (!link || newTab || link.target === '_blank' || !/^https?:$/.test(link.protocol)) return
  if (!confirmLeave()) event.preventDefault()
}

function onBeforeUnload(event) {
  if (!leaving) event.preventDefault()
}

export function useUnsavedChangesWarning(message) {
  useEffect(() => {
    if (!message) return
    warning = message
    document.addEventListener('click', onLinkClick, true)
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      warning = ''
      document.removeEventListener('click', onLinkClick, true)
      window.removeEventListener('beforeunload', onBeforeUnload)
    }
  }, [message])
}
