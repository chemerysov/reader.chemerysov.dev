import { createContext, useContext } from "react"

/**
 * Where what floats over the page is put, where that is not the page's body:
 * the browser extension draws in a frame of its own on another's page.
 */
export const PortalContainer = createContext<HTMLElement | undefined>(undefined)

export const usePortalContainer = () => useContext(PortalContainer)

/**
 * Whether an open menu may hold the page still. In the extension's frame it
 * leaves the page it lies over as it is.
 */
export const useModal = () => useContext(PortalContainer) === undefined
