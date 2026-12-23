import { Check } from "lucide-react"
import type { ReactNode } from "react"

import {
  downloadOf,
  languagesOf,
  type Model,
  type ModelId,
  MODELS,
} from "@/speech/catalog"
import { type Language, LANGUAGES } from "@/speech/languages"

import { Site, TextLink } from "./layout"

// What the catalog's figures do not say: where each model shines and where
// it does not.
const ABOUT: Record<ModelId, { for: string; body: ReactNode }> = {
  kokoro: {
    for: "English on a computer",
    body: (
      <>
        The most natural of the four, and the one Reader starts with on a
        computer. It says how long each sound lasts, so words light up exactly
        as you hear them. On a graphics card it is several times faster than
        speech; on a processor alone it only just keeps up, and falls behind at
        higher speeds. Its English voices are its best; the Spanish, French,
        Hindi, Italian and Portuguese ones are fewer and less polished.
      </>
    ),
  },
  supertonic: {
    for: "Other languages",
    body: (
      <>
        One model for thirty-one languages, and the only one here that speaks
        Polish, Arabic, Japanese and many more. It reads the text itself rather
        than a phonetic transcription, which is why it is not thrown by a
        language switch in the middle of a page. The download is the largest,
        and it does not say when each word falls, so the word highlight is an
        estimate.
      </>
    ),
  },
  "kitten-mini": {
    for: "Smaller downloads, more characters",
    body: (
      <>
        Close to Kokoro in size and build, with fifteen languages and voices
        that have a character of their own, from a museum guide to a sports
        announcer. It runs on the processor and keeps up with speech on a recent
        computer. A good second choice where Supertonic is too large.
      </>
    ),
  },
  "kitten-nano": {
    for: "Phones and slow connections",
    body: (
      <>
        A fifth of the size of the others and several times quicker, at some
        cost in naturalness. It is what Reader starts with on a phone, and the
        one to pick when the download matters or the device is old. Each of its
        eight languages is a small model of its own.
      </>
    ),
  },
}

// The languages some model speaks, the most widely covered first.
const SPOKEN = [...new Set(MODELS.flatMap(languagesOf))].toSorted(
  (a, b) =>
    MODELS.filter((model) => languagesOf(model).includes(b)).length -
      MODELS.filter((model) => languagesOf(model).includes(a)).length ||
    LANGUAGES[a].name.localeCompare(LANGUAGES[b].name)
)

const size = (model: Model) => {
  const card = downloadOf(model, "webgpu", "en")
  const processor = downloadOf(model, "wasm", "en")
  return card === processor ? `${card} MB` : `${processor} or ${card} MB`
}

export function Voices() {
  return (
    <Site>
      <section className="mx-auto max-w-5xl px-6 pt-14 pb-12 md:pt-20">
        <h1 className="text-4xl leading-[1.1] font-semibold tracking-tight">
          Choosing a voice
        </h1>
        <p className="mt-5 max-w-[38em] text-base/relaxed text-foreground/75">
          Reader runs four open speech models. They differ in how natural they
          sound, how much there is to download, how fast they are and which
          languages they speak. A voice can be changed at any time, in the
          middle of a text too.
        </p>
        <dl className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {MODELS.map((model) => (
            <a
              key={model.id}
              href={`#${model.id}`}
              className="group flex flex-col gap-1 rounded-xl border bg-card p-5 hover:border-primary/50"
            >
              <dt className="text-sm text-muted-foreground">
                {ABOUT[model.id].for}
              </dt>
              <dd className="text-lg font-medium group-hover:text-primary">
                {model.name}
              </dd>
            </a>
          ))}
        </dl>
      </section>

      {MODELS.map((model) => (
        <section key={model.id} id={model.id} className="scroll-mt-16 border-t">
          <div className="mx-auto grid max-w-5xl gap-x-12 gap-y-8 px-6 py-14 md:grid-cols-[1fr_1.2fr]">
            <div className="flex flex-col gap-4">
              <p className="text-sm text-muted-foreground">{model.maker}</p>
              <h2 className="-mt-3 text-2xl font-semibold tracking-tight">
                {model.name}
              </h2>
              <p className="max-w-[36em] text-base/relaxed text-foreground/75">
                {ABOUT[model.id].body}
              </p>
            </div>
            <dl className="grid h-fit grid-cols-[auto_1fr] gap-x-8 text-sm">
              <Fact name="Download">{size(model)}</Fact>
              <Fact name="Voices">{model.voices.length}</Fact>
              <Fact name="Languages">
                {languagesOf(model)
                  .map((language) => LANGUAGES[language].name)
                  .toSorted()
                  .join(", ")}
              </Fact>
              <Fact name="Runs on">
                {model.webgpu
                  ? "The graphics card, or the processor"
                  : "The processor"}
              </Fact>
              <Fact name="Word highlight">
                {model.timed ? "Exact" : "Estimated"}
              </Fact>
              <Fact name="Size">{model.parameters} million parameters</Fact>
              {model.grades !== undefined && (
                <Fact name="Grades">
                  <span className="flex flex-wrap gap-x-3 gap-y-1">
                    {model.voices
                      .filter((voice) => voice.grade !== undefined)
                      .map((voice) => (
                        <span key={voice.id} className="whitespace-nowrap">
                          {voice.name}{" "}
                          <span className="font-medium text-primary">
                            {voice.grade}
                          </span>
                        </span>
                      ))}
                  </span>
                  <span className="mt-2 block text-muted-foreground">
                    {model.grades.about}{" "}
                    <TextLink href={model.grades.url}>Its own list</TextLink>
                  </span>
                </Fact>
              )}
              <Fact name="Licence">
                <TextLink href={model.licence.url}>
                  {model.licence.name}
                </TextLink>
                , <TextLink href={model.url}>model card</TextLink>
              </Fact>
            </dl>
          </div>
        </section>
      ))}

      <section className="border-t">
        <div className="mx-auto max-w-5xl px-6 py-14">
          <h2 className="text-2xl font-semibold tracking-tight">
            Which model speaks what
          </h2>
          <p className="mt-4 max-w-[38em] text-base/relaxed text-foreground/75">
            A text in a language its voice was not made for is still read: the
            voice is given the sounds of that language and says them as well as
            it can, with an accent. Reader tells you when that happens and
            offers a model that speaks the language, where one does.
          </p>
          {/* Its own frame, so that what only screen readers read in it does
              not widen the page. */}
          <div className="relative mt-8 overflow-x-auto">
            <table className="w-full text-left text-sm max-sm:text-xs">
              <thead>
                <tr className="border-b align-bottom text-muted-foreground">
                  <th className="py-2 pr-3 font-normal">Language</th>
                  {MODELS.map((model) => (
                    <th
                      key={model.id}
                      className="w-[19%] px-1.5 py-2 font-normal sm:px-2"
                    >
                      {model.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {SPOKEN.map((language) => (
                  <Speakers key={language} language={language} />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="border-t">
        <div className="mx-auto grid max-w-5xl gap-x-12 gap-y-8 px-6 py-14 md:grid-cols-3">
          <Note title="Where the files come from">
            Each model is downloaded by your browser from its publisher on
            Hugging Face the first time you use it, then kept in the browser.
            The voices and the settings show what is kept and remove it.
          </Note>
          <Note title="Graphics card or processor">
            A browser with WebGPU runs Kokoro and Supertonic on the graphics
            card, several times faster. Chrome and Edge have it; so do recent
            Safari and Firefox on some systems. Reader picks by itself, and the
            settings let you overrule it.
          </Note>
          <Note title="Speed is Reader's, not the model's">
            Every model speaks at its own natural pace. Reader then stretches
            the audio in time, which is why 3× sounds like the same voice
            talking faster.
          </Note>
        </div>
      </section>
    </Site>
  )
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <>
      <dt className="border-b py-2.5 text-muted-foreground">{name}</dt>
      <dd className="border-b py-2.5">{children}</dd>
    </>
  )
}

function Speakers({ language }: { language: Language }) {
  return (
    <tr className="border-b">
      <th className="py-2 pr-3 font-normal">{LANGUAGES[language].name}</th>
      {MODELS.map((model) => (
        <td key={model.id} className="px-1.5 py-2 sm:px-2">
          {languagesOf(model).includes(language) && (
            <>
              <Check className="size-4 text-primary" aria-hidden="true" />
              <span className="sr-only">Yes</span>
            </>
          )}
        </td>
      ))}
    </tr>
  )
}

function Note({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="font-medium">{title}</h3>
      <p className="text-foreground/75">{children}</p>
    </div>
  )
}
