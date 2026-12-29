// The controls of a reading on a phone, from the build (pnpm build first):
// while the voice speaks only a pill stands at a side of the text, dragged or
// thrown to either side and kept there; paused or before a reading the bar has
// everything, and nothing is there twice. Nothing it plays is heard.
//   node test/pill.mjs [part]  ENGINE=webkit or firefox for those,
//                              SHOTS=<folder> for pictures
import { mkdir } from "node:fs/promises"
import { join } from "node:path"

import { serve } from "../tools/serve.mjs"
import { open } from "./voices.mjs"

const engine = process.env.ENGINE ?? "chromium"
const shots = process.env.SHOTS
if (shots) {
  await mkdir(shots, { recursive: true })
}
const own = process.env.BASE ? null : await serve()
const base = process.env.BASE ?? own.url
const check = (ok, message) => {
  console.log(`${ok ? "ok " : "FAIL"} ${message}`)
  if (!ok) {
    process.exitCode = 1
  }
}

const PHONE = { width: 390, height: 844 }
const NAMES = [
  "Next sentence",
  "Faster",
  "Slower",
  "Previous sentence",
  "Pause",
]
const GAP = 8
const near = (a, b, by = 1.5) => Math.abs(a - b) <= by

/** A page on a touch screen of that size, and what is asked of it. */
async function phone(options = {}, settings = {}) {
  const opened = await open({
    settings: {
      voice: { model: "kitten-nano", voice: "eleanor" },
      ...settings,
    },
    options: { viewport: PHONE, hasTouch: true, ...options },
  })
  const { page } = opened
  page.setDefaultTimeout(20_000)
  const button = (name) => page.getByRole("button", { name, exact: true })
  return {
    ...opened,
    button,
    shot: (name) =>
      shots && page.screenshot({ path: join(shots, `${name}-${engine}.png`) }),
    /** Every button over the text that can be seen and pressed. */
    buttons: () =>
      page.evaluate(() =>
        [...document.querySelectorAll("[data-bar] button")]
          .filter(
            (each) =>
              each.checkVisibility({ visibilityProperty: true }) &&
              each.closest("[inert]") === null
          )
          .map(
            (each) => each.ariaLabel ?? each.querySelector("span").textContent
          )
      ),
    box: (selector) =>
      page.evaluate((wanted) => {
        const { x, y, width, height } = document
          .querySelector(wanted)
          .getBoundingClientRect()
        return { x, y, width, height }
      }, selector),
    /** Waits until the glass stands still. */
    still: () =>
      page.evaluate(async () => {
        const glass = document.querySelector("[data-glass]")
        let last = ""
        for (let same = 0; same < 12;) {
          await new Promise(requestAnimationFrame)
          const { x, y, width, height } = glass.getBoundingClientRect()
          const now = [x, y, width, height].join()
          same = now === last ? same + 1 : 0
          last = now
        }
      }),
    lit: () =>
      page.evaluate(
        () =>
          CSS.highlights
            ?.get("reader-sentence")
            ?.values()
            .next()
            .value?.cloneContents().textContent ?? ""
      ),
    speed: () =>
      page.evaluate(() => Number(localStorage.getItem("reader-speed") ?? 1)),
    place: () =>
      page.evaluate(
        () => JSON.parse(localStorage.getItem("reader-settings")).buttonsPlace
      ),
    async read(sentences = 60) {
      await page.goto(`${base}/app/new`, { waitUntil: "load" })
      await page
        .locator('button[data-status]:not([data-status="starting"])')
        .waitFor()
      await page
        .getByLabel("Text to read aloud")
        .fill(
          Array.from(
            { length: sentences },
            (_, i) => `Sentence number ${i + 1} is here to be read to its end.`
          ).join(" ")
        )
      await button("Read aloud").tap()
      await page.waitForFunction(
        () => CSS.highlights?.get("reader-word")?.size > 0
      )
    },
    /** Drags the pill by so much, slowly unless told otherwise. */
    async drag(from, by, { steps = 12, wait = 16, rest = 200 } = {}) {
      await page.mouse.move(from.x, from.y)
      await page.mouse.down()
      for (let i = 1; i <= steps; i++) {
        await page.mouse.move(
          from.x + (by.x * i) / steps,
          from.y + (by.y * i) / steps
        )
        if (wait > 0) {
          await page.waitForTimeout(wait)
        }
      }
      if (rest > 0) {
        await page.waitForTimeout(rest)
      }
      await page.mouse.up()
    },
  }
}

/** Whatever went wrong in the page is a fault. */
function report(errors) {
  for (const error of errors) {
    // Of WebKit's two, one is Playwright's own, as it takes a picture, and one
    // tells of a page that was left.
    if (
      !/\[W:onnxruntime|Refused to apply a stylesheet|Context is stopped/.test(
        error
      )
    ) {
      check(false, `error: ${error.slice(0, 300)}`)
    }
  }
}

/** Ends a part. */
async function close({ context, errors }) {
  report(errors)
  await context.close()
}

const right = (box) => box.x + box.width
const foot = (box) => box.y + box.height
const ROOM = "main:not([hidden])"
const GLASS = "[data-glass]"
const numberIn = (sentence) => Number(/number (\d+)/.exec(sentence)?.[1])

const parts = {
  async controls() {
    const at = await phone()
    const { page, button } = at
    await page.goto(`${base}/app/new`, { waitUntil: "load" })
    await button("Read aloud").waitFor()
    check(
      !(await at.buttons()).some((name) => /Faster|Slower|Pause/.test(name)),
      "before a reading only the bar is there"
    )
    await at.read()
    await at.still()
    await at.shot("pill")
    const names = await at.buttons()
    check(
      names.join() === NAMES.join(),
      `while it reads there is only the pill (${names.join(", ")})`
    )
    const room = await at.box(ROOM)
    const pill = await at.box(GLASS)
    check(
      pill.width < 60 &&
        near(right(pill), right(room) - GAP) &&
        near(foot(pill), foot(room) - GAP),
      `it stands in the corner (${JSON.stringify(pill)})`
    )
    let last = pill.y
    for (const name of NAMES) {
      const box = await button(name).boundingBox()
      check(
        box.width >= 44 &&
          box.height >= 44 &&
          box.y >= last &&
          box.x >= pill.x &&
          right(box) <= right(pill) &&
          foot(box) <= foot(pill),
        `${name} is on it, in its order, and takes a tap in ${box.width} × ${box.height}`
      )
      last = foot(box) - 1
    }

    // Pressed as fast as they come, each counts.
    for (let i = 0; i < 5; i++) {
      const { x, y } = await button("Faster").boundingBox()
      await page.touchscreen.tap(x + 20, y + 20)
    }
    check((await at.speed()) === 2.25, "five quick presses are five steps")
    for (let i = 0; i < 7; i++) {
      await button("Faster").tap()
    }
    check(
      (await at.speed()) === 4 && (await button("Faster").isDisabled()),
      "it ends at the fastest"
    )
    const { x, y } = await button("Faster").boundingBox()
    const was = numberIn(await at.lit())
    await page.touchscreen.tap(x + 20, y + 20)
    for (let i = 0; i < 13; i++) {
      await button("Slower").tap()
    }
    check(
      (await at.speed()) === 0.75 && (await button("Slower").isDisabled()),
      "and at the slowest"
    )
    check(
      numberIn(await at.lit()) - was <= 3,
      "a press of what goes no further reads nothing"
    )

    const before = numberIn(await at.lit())
    for (let i = 0; i < 4; i++) {
      await button("Next sentence").tap()
    }
    await page.waitForTimeout(500)
    const after = numberIn(await at.lit())
    check(
      after >= before + 4 && after <= before + 5,
      `four presses go four sentences on (${before} to ${after})`
    )
    for (let i = 0; i < 3; i++) {
      await button("Previous sentence").tap()
    }
    await page.waitForTimeout(500)
    const back = numberIn(await at.lit())
    check(
      back <= after - 2 && back >= after - 3,
      `three go three back (${back})`
    )
    await close(at)
  },

  async pause() {
    const at = await phone()
    const { page, button } = at
    await page.goto(`${base}/app/new`, { waitUntil: "load" })
    await button("Read aloud").waitFor()
    const rest = await at.box(GLASS)
    await at.read()
    await at.still()
    const pill = await at.box(GLASS)

    // Beside the pill nothing reads.
    const heard = async () => numberIn(await at.lit())
    const was = await heard()
    for (const [x, y] of [
      [pill.x - 6, pill.y + 40],
      [pill.x + 20, pill.y - 6],
    ]) {
      await page.touchscreen.tap(x, y)
      await page.waitForTimeout(250)
    }
    check(
      (await heard()) - was <= 1,
      "a tap just beside the pill reads nothing"
    )

    // A second press meant for the pill is lost.
    const pause = await button("Pause").boundingBox()
    const middle = [pause.x + pause.width / 2, pause.y + pause.height / 2]
    await page.touchscreen.tap(...middle)
    await page.waitForTimeout(150)
    await page.touchscreen.tap(...middle)
    await at.still()
    await page.waitForTimeout(500)
    check(
      (await button("Resume").count()) === 1 &&
        (await page.getByRole("menu").count()) === 0,
      "a second press of Pause does nothing"
    )
    await at.shot("paused")
    const names = await at.buttons()
    check(
      names.length === 5 &&
        ["Previous sentence", "Resume", "Next sentence", "Stop"].every((name) =>
          names.includes(name)
        ),
      `paused, the bar has everything (${names.join(", ")})`
    )
    const docked = await at.box(GLASS)
    check(
      near(docked.x + docked.width / 2, PHONE.width / 2) &&
        near(foot(docked), foot(rest)),
      "it lies along the foot as before"
    )

    // A second press of Resume does not read from the text it leaves bare.
    const paused = await heard()
    const resume = await button("Resume").boundingBox()
    const there = [resume.x + 20, resume.y + resume.height / 2]
    await page.touchscreen.tap(...there)
    await page.waitForTimeout(350)
    await page.touchscreen.tap(...there)
    await page.waitForTimeout(400)
    check(
      (await button("Pause").count()) === 1 && (await heard()) - paused <= 1,
      "a second press of Resume reads nothing else"
    )

    // Paused and gone on with many times over, also halfway.
    for (const wait of [40, 90, 160, 30, 260, 70, 120, 500]) {
      await page.keyboard.press("Space")
      await page.waitForTimeout(wait)
    }
    await at.still()
    await page.waitForTimeout(500)
    const again = await at.box(GLASS)
    check(
      (await button("Pause").count()) === 1 &&
        near(again.x, pill.x) &&
        near(again.width, pill.width) &&
        (await at.buttons()).join() === NAMES.join(),
      "turned round again and again it ends where it belongs"
    )

    // The way back to the reading stands clear of the pill.
    await page.mouse.move(150, 300)
    await page.mouse.wheel(0, 500)
    await button("Follow reading").waitFor()
    await page.waitForTimeout(600)
    await at.shot("strayed")
    const follow = await button("Follow reading").boundingBox()
    check(
      right(follow) <= pill.x && foot(follow) > foot(pill) - 60,
      "Follow reading stands at the foot, beside the pill"
    )
    await button("Follow reading").tap()
    await close(at)
  },

  async drag() {
    const at = await phone()
    const { page, button } = at
    await at.read()
    await at.still()
    const room = await at.box(ROOM)
    const pill = await at.box(GLASS)
    const grip = { x: pill.x + pill.width / 2, y: pill.y + 120 }
    await page.mouse.move(grip.x, grip.y)
    await page.mouse.down()
    await page.mouse.move(grip.x - 60, grip.y - 90, { steps: 6 })
    await page.waitForTimeout(250)
    const carried = await at.box(GLASS)
    check(
      near(carried.x + carried.width / 2, grip.x - 60, 3) &&
        near(carried.y + carried.height / 2, pill.y + pill.height / 2 - 90, 3),
      `it follows the finger (${JSON.stringify(carried)})`
    )
    await page.mouse.up()
    await at.still()
    const back = await at.box(GLASS)
    check(
      near(back.x, pill.x) && near(back.y, pill.y - 90, 3),
      "let go of near a side, it goes back to it at its height"
    )

    const speed = await at.speed()
    await at.drag({ x: grip.x, y: back.y + 80 }, { x: -230, y: -60 })
    await at.still()
    const left = await at.box(GLASS)
    check(
      near(left.x, room.x + GAP),
      "carried across, it stays at the other side"
    )
    check(
      (await at.speed()) === speed && (await button("Pause").count()) === 1,
      "a button under the finger that drags is not pressed"
    )
    await at.shot("left")
    check((await at.place()).x === 0, "where it is left is kept")

    // Thrown: a short way, fast, takes it across. On a busy computer the mouse
    // of a check can be too slow for a throw, which is then made again.
    let furthest = 0
    for (let i = 0; i < 3 && furthest < PHONE.width / 2; i++) {
      await at.drag(
        { x: left.x + left.width / 2, y: left.y + 100 },
        { x: 130, y: 0 },
        { steps: 7, wait: 0, rest: 0 }
      )
      furthest = await page.evaluate(async () => {
        const glass = document.querySelector("[data-glass]")
        let far = 0
        for (let frame = 0; frame < 50; frame++) {
          await new Promise(requestAnimationFrame)
          far = Math.max(far, glass.getBoundingClientRect().right)
        }
        return far
      })
    }
    await at.still()
    const thrown = await at.box(GLASS)
    check(near(thrown.x, pill.x), "thrown, it goes across")
    check(
      furthest <= PHONE.width,
      `and stays on the screen (${Math.round(furthest)})`
    )

    // A busy phone may tell of the finger only as it comes down and lifts.
    for (const by of [-240, 240]) {
      await page.evaluate(async (far) => {
        const target = document.querySelector('[aria-label="Slower"]')
        const box = target.getBoundingClientRect()
        const send = (type, x) =>
          target.dispatchEvent(
            new PointerEvent(type, {
              bubbles: true,
              pointerId: 9,
              pointerType: "touch",
              clientX: box.x + 10 + x,
              clientY: box.y + 10,
            })
          )
        send("pointerdown", 0)
        await new Promise((resolve) => setTimeout(resolve, 280))
        send("pointerup", far)
        target.click()
      }, by)
      await at.still()
      const { x } = await at.box(GLASS)
      check(
        near(x, by < 0 ? left.x : pill.x) && (await at.speed()) === speed,
        "dragged without a word in between, it goes there and presses nothing"
      )
    }

    // Past the edge of its room, held there, and let go of.
    await at.drag(
      { x: thrown.x + 27, y: thrown.y + 100 },
      { x: -30, y: 4 - thrown.y - 100 }
    )
    await at.still()
    const top = await at.box(GLASS)
    check(near(top.y, room.y + GAP), "it goes no higher than its room")

    // Kept for the next visit.
    await page.waitForTimeout(800)
    report(at.errors)
    await page.reload({ waitUntil: "load" })
    // What was under way as the page went says so.
    at.errors.length = 0
    const read = page.getByRole("button", { name: /^(Continue|Read aloud)$/ })
    await read.tap()
    await button("Pause").waitFor()
    await at.still()
    const kept = await at.box(GLASS)
    check(
      near(kept.x, top.x) && near(kept.y, top.y),
      "on the next visit it floats where it was left"
    )
    await close(at)
  },

  // Turned on its side the screen is too low for a column.
  async row() {
    const at = await phone()
    const { page, button } = at
    await at.read()
    await at.still()
    const pill = await at.box(GLASS)
    await page.setViewportSize({ width: 844, height: 340 })
    await page.waitForTimeout(300)
    await at.still()
    await at.shot("row")
    const row = await at.box(GLASS)
    const room = await at.box(ROOM)
    const order = []
    for (const name of NAMES) {
      order.push((await button(name).boundingBox()).x)
    }
    check(
      row.width > 250 &&
        row.height < 60 &&
        row.y >= room.y &&
        foot(row) <= foot(room) &&
        near(right(row), right(room) - GAP),
      `on a low screen it is a row (${Math.round(row.width)} × ${Math.round(row.height)})`
    )
    check(
      order.every((left, i) => i === 0 || left < order[i - 1]),
      "with the pause first"
    )
    await button("Pause").tap()
    await at.still()
    await at.shot("row-paused")
    const docked = await at.box(GLASS)
    check(foot(docked) <= foot(room), "paused there, the bar is whole")
    await button("Resume").tap()
    await page.setViewportSize(PHONE)
    await page.waitForTimeout(500)
    await at.still()
    const again = await at.box(GLASS)
    check(
      near(again.x, pill.x) && near(again.y, pill.y),
      "turned back in the middle of it, it is a column again"
    )
    await close(at)
  },

  // Read to its end, and with the pill switched off.
  async bar() {
    const at = await phone()
    await at.read(1)
    await at.button("Read aloud").waitFor({ timeout: 60_000 })
    await at.still()
    check(
      (await at.buttons()).includes("Read aloud"),
      "read to its end, the bar is back"
    )
    await at.page.goto(`${base}/app/settings`, { waitUntil: "load" })
    await at.page
      .getByRole("switch", { name: "Floating buttons while reading" })
      .tap()
    await at.read()
    await at.page.waitForTimeout(600)
    const names = await at.buttons()
    check(
      names.includes("Stop") &&
        names.includes("Pause") &&
        !names.includes("Faster"),
      "switched off, the bar stays while it reads"
    )
    await close(at)
  },

  // Without motion it fades, and is never between its two places.
  async still() {
    const at = await phone({ reducedMotion: "reduce" })
    await at.read()
    await at.still()
    const seen = await at.page.evaluate(async () => {
      const glass = document.querySelector("[data-glass]")
      const sizes = new Set()
      let faintest = 1
      document.querySelector('[aria-label="Pause"]').click()
      for (let i = 0; i < 40; i++) {
        await new Promise(requestAnimationFrame)
        sizes.add(Math.round(glass.getBoundingClientRect().width / 60))
        faintest = Math.min(faintest, Number(getComputedStyle(glass).opacity))
      }
      return { sizes: sizes.size, faintest }
    })
    check(
      seen.sizes === 2 && seen.faintest < 0.6,
      `with reduced motion it fades from one place to the other (${JSON.stringify(seen)})`
    )
    await close(at)
  },

  // The landing page is read with the same controls.
  async landing() {
    const at = await phone()
    const { page, button } = at
    await page.goto(`${base}/`, { waitUntil: "load" })
    await page
      .getByRole("button", { name: /listen/i })
      .first()
      .tap()
    await button("Pause").waitFor()
    await at.still()
    await at.shot("landing")
    const pill = await at.box(GLASS)
    check(
      pill.width < 60 && near(foot(pill), PHONE.height - GAP),
      "the landing page has the pill too"
    )
    // What lies under the room of the pill still answers.
    check(
      await page.evaluate(
        () =>
          document
            .elementFromPoint(120, 400)
            ?.closest("[aria-label=Player]") === null
      ),
      "and the page below it is left to the finger"
    )
    await button("Pause").tap()
    await button("Stop").tap()
    await close(at)
  },

  // A tablet and a narrow window with a mouse keep the bar.
  async others() {
    for (const [name, options] of Object.entries({
      "a tablet": { viewport: { width: 820, height: 1180 } },
      "a narrow window": { hasTouch: false },
    })) {
      const at = await phone(options)
      await at.page.goto(`${base}/app/new`, { waitUntil: "load" })
      await at.page
        .getByLabel("Text to read aloud")
        .fill("One is here. Two is here. Three is here. Four is here.")
      await at.button("Read aloud").click()
      await at.button("Pause").waitFor()
      const names = await at.buttons()
      check(
        names.includes("Stop") && !names.includes("Faster"),
        `${name} keeps the bar`
      )
      await close(at)
    }
  },
}

// A few at a time: more at once would starve the speech.
const [, , only] = process.argv
const waiting = Object.keys(parts).filter(
  (name) => only === undefined || name === only
)
const work = async () => {
  for (let next = waiting.shift(); next; next = waiting.shift()) {
    await parts[next]().catch((error) =>
      check(false, `${next}: ${String(error).split("\n")[0]}`)
    )
  }
}
await Promise.all([work(), work(), work()])
own?.close()
// A part that broke off has left its browser open.
process.exit()
