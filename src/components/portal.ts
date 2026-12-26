import { createContext, useContext } from "react"

/**
 * Where what floats over the page is put, where that is not the page's body:
 * the browser extension draws in a frame of its own on another's page.
 */
export const PortalContainer = createContext<HTMLElement | undefined>(undefined)

export const usePortalContainer = () => useContext(PortalContainer)
