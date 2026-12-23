import { Action, Site } from "./layout"

export function NotFound() {
  return (
    <Site>
      <section className="mx-auto flex max-w-5xl flex-col items-start gap-5 px-6 py-24">
        <h1 className="text-4xl font-semibold tracking-tight">
          Nothing at this address
        </h1>
        <p className="text-base/relaxed text-foreground/75">
          The page may have moved. Reader itself is where it always was.
        </p>
        <Action href="/app/">Open Reader</Action>
      </section>
    </Site>
  )
}
