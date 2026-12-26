// What a text does under the mouse, for the checks of the app and of the
// extension: a sentence is lit up over its letters, over the space between
// its words and its lines, and nowhere else.

const isLit = (page) =>
  page.evaluate(() => (CSS.highlights.get("reader-hover")?.size ?? 0) > 0)

const middle = (box) => (box.top + box.bottom) / 2

/** `paragraph` is a locator of one with several lines, in sight. */
export async function checkHover(page, paragraph, check) {
  const at = await paragraph.evaluate((element) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
    const letters = []
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      for (let i = 0; i < node.length; i++) {
        const range = new Range()
        range.setStart(node, i)
        range.setEnd(node, i + 1)
        const box = range.getBoundingClientRect()
        if (box.width > 0) {
          letters.push({
            left: box.left,
            right: box.right,
            top: box.top,
            bottom: box.bottom,
          })
        }
      }
    }
    const lines = []
    for (const box of letters) {
      const last = lines.at(-1)
      if (last !== undefined && Math.abs(last.top - box.top) < 6) {
        last.right = Math.max(last.right, box.right)
      } else {
        lines.push({ ...box })
      }
    }
    return { letters, lines }
  })
  const { letters, lines } = at
  const over = async (x, y) => {
    await page.mouse.move(x, y)
    return isLit(page)
  }

  // Every third letter, near each of its sides: a place between two letters
  // is told from either.
  const dark = []
  for (let i = 0; i < letters.length; i += 3) {
    const box = letters[i]
    for (const share of [0.15, 0.85]) {
      const x = box.left + (box.right - box.left) * share
      if (!(await over(x, middle(box)))) {
        dark.push([i, share])
      }
    }
  }
  check(
    lines.length > 1 && dark.length === 0,
    `a sentence is lit up over each of its letters and spaces (${letters.length} letters, ${lines.length} lines, dark at ${JSON.stringify(dark.slice(0, 5))})`
  )
  const between = []
  for (let i = 1; i < lines.length; i++) {
    between.push(
      await over(lines[i].left + 30, (lines[i - 1].bottom + lines[i].top) / 2)
    )
  }
  check(between.every(Boolean), "and between its lines")

  const white = []
  for (const line of lines) {
    for (const away of [12, 40, 120]) {
      for (const x of [line.left - away, line.right + away]) {
        if (x > 1 && x < page.viewportSize().width - 1) {
          white.push([x, middle(line)])
        }
      }
    }
  }
  const lit = []
  for (const [x, y] of white) {
    if (await over(x, y)) {
      lit.push([Math.round(x), Math.round(y)])
    }
  }
  check(
    white.length > 4 && lit.length === 0,
    `and nowhere in the white beside it (${white.length} places, lit at ${JSON.stringify(lit.slice(0, 5))})`
  )
  return { white: white[0], letter: letters[2] }
}
