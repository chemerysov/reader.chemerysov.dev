import type { ReactNode } from "react"

import { MODELS } from "@/speech/catalog"

// The models that read the pages of PDFs (`src/pdf/models.ts`), all by
// PaddlePaddle under one licence.
const PAGE_MODELS = [
  ["PP-DocLayoutV4", "https://huggingface.co/PaddlePaddle/PP-DocLayoutV4_onnx"],
  ["PP-OCRv6", "https://huggingface.co/PaddlePaddle/PP-OCRv6_small_rec_onnx"],
  [
    "PP-OCRv5",
    "https://huggingface.co/PaddlePaddle/eslav_PP-OCRv5_mobile_rec_onnx",
  ],
] as const

import { Site, TextLink } from "./layout"
import { SOURCE } from "./links"

const UPDATED = "27 December 2026"

export function Legal() {
  return (
    <Site>
      <article className="mx-auto max-w-2xl px-6 pt-14 pb-20 md:pt-20">
        <h1 className="text-4xl leading-[1.1] font-semibold tracking-tight">
          Privacy and terms
        </h1>
        <p className="mt-5 text-base/relaxed text-foreground/75">
          Reader is built so that there is little to say here: your text is
          turned into speech on your own device, and Reader collects nothing
          about you.
        </p>

        <Part title="Who runs it">
          <p>
            Reader is made and run by Andrii Chemerysov, in the United Kingdom.
            Questions go to{" "}
            <TextLink href="mailto:andrii@chemerysov.dev">
              andrii@chemerysov.dev
            </TextLink>
            .
          </p>
        </Part>

        <Part title="What stays on your device">
          <p>
            The text you paste, the files you open, books and PDFs among them,
            the text Reader makes of them and their pictures, the library of
            what you have read and how far you got in each, your settings, and
            the models you have downloaded. All of it is kept by your browser,
            for this site only, and none of it is sent to Reader&rsquo;s server
            or to anyone else.
          </p>
          <p>
            You can turn the library off, remove single texts or models, or
            remove everything, in Reader&rsquo;s library, voices and settings.
            Clearing this site&rsquo;s data in the browser does the same.
          </p>
        </Part>

        <Part title="What leaves it">
          <p>
            Opening the site asks its server, in Finland, for the pages, as any
            website does. The server keeps no log of requests and no record of
            visitors&rsquo; addresses.
          </p>
          <p>
            The first time you use a voice, your browser downloads its model
            from Hugging Face. Like any download, that gives Hugging Face your
            IP address, which its{" "}
            <TextLink href="https://huggingface.co/privacy">
              privacy policy
            </TextLink>{" "}
            covers. It learns which model you fetched and nothing about what you
            read. Later readings with the same voice make no request to it.
          </p>
          <p>
            The first PDF that needs them does the same for the models that read
            pages: one that tells columns, tables and figures apart, on a
            computer, where the file does not say what its parts are, and two
            that recognise text where a page is only a picture. The PDF itself
            stays on your device.
          </p>
          <p>
            Reader sets no cookies, has no accounts and runs no analytics or
            advertising.
          </p>
        </Part>

        <Part id="extension" title="The browser extension">
          <p>
            Reader&rsquo;s extension reads web pages aloud. It looks at a page
            only when you ask it to, with its button, its key or Read selection
            aloud in the page&rsquo;s menu, and it looks at that page alone. The
            page&rsquo;s text is turned into speech on your device. Neither the
            text nor the address of the page is sent to Reader, to Hugging Face
            or to anyone else, and neither is saved.
          </p>
          <p>
            Your settings and the voices you have downloaded are kept by your
            browser in the extension&rsquo;s own storage. You can remove them in
            its settings, and they go when you remove the extension. A voice is
            downloaded from Hugging Face the first time you use it, as described
            above. The extension sends no other request of its own.
          </p>
          <p>
            What the extension reads from a page is used to read that page to
            you and for nothing else: it is not sold, passed on, or used for
            advertising or to judge anyone&rsquo;s credit. The extension follows
            the{" "}
            <TextLink href="https://developer.chrome.com/docs/webstore/program-policies/limited-use">
              Chrome Web Store User Data Policy
            </TextLink>
            , including its Limited Use requirements.
          </p>
        </Part>

        <Part title="Your rights">
          <p>
            Because Reader holds no personal data about you, there is nothing
            for it to show, correct or delete on request; what exists is in your
            own browser and under your control. If you think this notice is
            wrong, write to the address above. In the United Kingdom you can
            also complain to the{" "}
            <TextLink href="https://ico.org.uk/make-a-complaint/">
              Information Commissioner&rsquo;s Office
            </TextLink>
            .
          </p>
        </Part>

        <Part title="The voices are generated by AI">
          <p>
            Every voice in Reader is synthetic: what you hear is generated by an
            AI model from the text you gave it. No recording of a person is
            played.
          </p>
          <p>
            The front page can be listened to. That recording was made
            beforehand by the same means, with Kokoro&rsquo;s voice Heart, and
            its file is marked as generated by AI.
          </p>
        </Part>

        <Part title="PDFs are read by models too">
          <p>
            What is read aloud of a PDF, or of a picture of a page, is what the
            file says of its parts or, where it says nothing, what those models
            make of its pages. Either can put parts of a page in the wrong
            order, leave something out or, on a scan, mistake a word. The page
            is shown as it is, so that what is heard can be checked against it.
          </p>
        </Part>

        <Part title="The models and their licences">
          <p>
            The models are the work of their makers, not of Reader. Your browser
            fetches each from its publisher, and your use of it is under its own
            licence:
          </p>
          <ul className="flex flex-col gap-1.5">
            {MODELS.map((model) => (
              <li key={model.id}>
                <TextLink href={model.url}>{model.name}</TextLink> by{" "}
                {model.maker},{" "}
                <TextLink href={model.licence.url}>
                  {model.licence.name}
                </TextLink>
              </li>
            ))}
            {PAGE_MODELS.map(([name, url]) => (
              <li key={name}>
                <TextLink href={url}>{name}</TextLink> by PaddlePaddle,{" "}
                <TextLink href="https://www.apache.org/licenses/LICENSE-2.0">
                  Apache-2.0
                </TextLink>
              </li>
            ))}
          </ul>
          <p>
            Supertonic&rsquo;s licence, OpenRAIL-M, permits use on conditions:
            among them, not to harm or deceive people with the model and not to
            imitate a person without their consent. Using Supertonic in Reader
            means accepting those conditions.
          </p>
        </Part>

        <Part title="Using Reader">
          <p>
            Reader is free to use, for any purpose the licences above allow.
            What you have it read, and what you do with what you hear, are your
            responsibility: read only texts you are entitled to use. Reader does
            not open books that their seller has locked against copying.
          </p>
          <p>
            Reader is free software under the{" "}
            <TextLink href="https://www.gnu.org/licenses/gpl-3.0.html">
              GNU General Public License
            </TextLink>
            , version 3 or later, with its{" "}
            <TextLink href={SOURCE}>source code</TextLink> on GitHub and the{" "}
            <TextLink href="/licenses.txt">licences</TextLink> of the code it
            includes on this site. As that licence says, it comes as it is,
            without warranty of any kind.
          </p>
        </Part>

        <p className="mt-12 text-sm text-muted-foreground">
          Last changed on {UPDATED}.
        </p>
      </article>
    </Site>
  )
}

function Part({
  id,
  title,
  children,
}: {
  id?: string
  title: string
  children: ReactNode
}) {
  return (
    <section
      id={id}
      className="mt-10 flex scroll-mt-20 flex-col gap-3 text-base/relaxed text-foreground/75"
    >
      <h2 className="text-lg font-medium text-foreground">{title}</h2>
      {children}
    </section>
  )
}
