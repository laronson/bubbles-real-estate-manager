import { useEffect } from 'react'
import {
  AlertDialog, AlertDialogBackdrop, AlertDialogClose, AlertDialogContent, AlertDialogDescription, AlertDialogTitle,
  createConfirm,
} from '@ui-sdk/react/alert-dialog'

const confirm = createConfirm()
let unsaved = ''
let leaving = false

// iPhone doesn't show the browser's own unsaved changes prompt, so in-app links and buttons ask here.
export async function confirmLeave() {
  if (!unsaved) return true
  if (!await confirm({ unsaved })) return false
  leaving = true
  setTimeout(() => { leaving = false }, 1000)
  return true
}

async function onLinkClick(event) {
  const link = event.target.closest?.('a[href]')
  const newTab = event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
  if (!link || newTab || link.target === '_blank' || !/^https?:$/.test(link.protocol)) return
  event.preventDefault()
  if (await confirmLeave()) window.location.assign(link.href)
}

function onBeforeUnload(event) {
  if (!leaving) event.preventDefault()
}

export function useUnsavedChangesWarning(description) {
  useEffect(() => {
    if (!description) return
    unsaved = description
    document.addEventListener('click', onLinkClick, true)
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      unsaved = ''
      document.removeEventListener('click', onLinkClick, true)
      window.removeEventListener('beforeunload', onBeforeUnload)
    }
  }, [description])
}

export function UnsavedChangesDialog() {
  return (
    <AlertDialog controller={confirm.controller}>
      <AlertDialogBackdrop />
      <AlertDialogContent className="unsaved-dialog">
        {state => (
          <>
            <AlertDialogTitle>Leave without saving?</AlertDialogTitle>
            <AlertDialogDescription>{state.payload?.unsaved}</AlertDialogDescription>
            <div className="unsaved-actions">
              <AlertDialogClose>Keep editing</AlertDialogClose>
              <AlertDialogClose value="confirm" data-variant="solid" data-agent-confirm="Discards the unsaved changes">
                Discard changes
              </AlertDialogClose>
            </div>
          </>
        )}
      </AlertDialogContent>
    </AlertDialog>
  )
}
