import type { ReactNode } from "react"

import { Logo } from "@/components/logo"

import { SOURCE } from "./links"

const link = "text-muted-foreground hover:text-foreground"

/** The frame of every page outside the app: its header and its footer. */
export function Site({
  children,
  glow = false,
  voice,
}: {
  children: ReactNode
  /** A faint wash of the accent behind the top of the page. */
  glow?: boolean
  /** The voice that reads the page aloud, in the header. */
  voice?: ReactNode
}) {
  return (
    <div className={`flex min-h-screen flex-col ${glow ? "top-glow" : ""}`}>
      {/* Stays at the top of the window as the page scrolls under it. */}
      <header className="sticky top-0 z-40 border-b bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-4 px-6">
          <a href="/" className="flex items-center gap-2 font-semibold">
            <Logo />
            Reader
          </a>
          <nav className="flex items-center gap-5 text-sm max-sm:gap-4">
            {voice}
            <a href="/voices/" className={link}>
              Voices
            </a>
            <a href={SOURCE} className={`${link} max-sm:hidden`}>
              Source
            </a>
            <a
              href="/app/"
              className="rounded-md bg-primary px-3.5 py-1.5 font-medium text-primary-foreground hover:bg-primary/85"
            >
              Open Reader
            </a>
          </nav>
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t px-6 py-6 text-sm">
        <a href="https://chemerysov.dev" className={link}>
          Created by Andrii Chemerysov
        </a>
        <nav className="flex flex-wrap gap-x-5 gap-y-2">
          <a href="/voices/" className={link}>
            Voices
          </a>
          <a href="/legal/" className={link}>
            Privacy and terms
          </a>
          <a href="/licenses.txt" className={link}>
            Licences
          </a>
          <a href={SOURCE} className={link}>
            Source
          </a>
        </nav>
      </footer>
    </div>
  )
}

/** A link within running text. */
export function TextLink({
  href,
  children,
}: {
  href: string
  children: ReactNode
}) {
  return (
    <a
      href={href}
      className="text-foreground underline decoration-foreground/30 underline-offset-4 hover:decoration-foreground"
    >
      {children}
    </a>
  )
}

/** The page's main action, as a link. */
export function Action({
  href,
  children,
}: {
  href: string
  children: ReactNode
}) {
  return (
    <a
      href={href}
      className="rounded-lg bg-primary px-5 py-2.5 font-medium text-primary-foreground hover:bg-primary/85"
    >
      {children}
    </a>
  )
}
