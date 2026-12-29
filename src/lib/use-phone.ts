import { useSyncExternalStore } from "react"

// A phone, held either way. A tablet is larger, and a narrow window is worked
// with a mouse.
const PHONE =
  "(pointer: coarse) and (max-width: 639.98px), (pointer: coarse) and (max-height: 499.98px)"

function subscribe(listener: () => void) {
  const query = matchMedia(PHONE)
  query.addEventListener("change", listener)
  return () => query.removeEventListener("change", listener)
}

/** Whether this is the touch screen of a phone. */
export const usePhone = () =>
  useSyncExternalStore(subscribe, () => matchMedia(PHONE).matches)
