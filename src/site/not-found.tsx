import { Site } from "./layout"

export function NotFound() {
  return (
    <Site>
      <section className="mx-auto flex max-w-5xl flex-col items-start gap-5 px-6 py-24">
        <h1 className="text-4xl font-semibold tracking-tight">
          Nothing at this address
        </h1>
        <p className="text-base/relaxed text-muted-foreground">
          The page may have moved. Reader itself is where it always was.
        </p>
        <a
          href="/app/"
          className="rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/85"
        >
          Open Reader
        </a>
      </section>
    </Site>
  )
}
