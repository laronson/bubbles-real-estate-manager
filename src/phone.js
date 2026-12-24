import { useSyncExternalStore } from 'react'

const phone = window.matchMedia('(max-width: 750px)')

function subscribe(onChange) {
  phone.addEventListener('change', onChange)
  return () => phone.removeEventListener('change', onChange)
}

export function usePhoneLayout() {
  return useSyncExternalStore(subscribe, () => phone.matches)
}
