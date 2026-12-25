/** Asks for something of one line of the library, by its menu. */
export async function ask(page, name, what) {
  const line = page.getByRole("listitem").filter({
    has: page.getByRole("button", { name: new RegExp(`^Actions for ${name}`) }),
  })
  await line.hover()
  await line.getByRole("button", { name: /^Actions for/ }).click()
  await page.getByRole("menuitem", { name: what, exact: true }).click()
}

/** Removes a text, or a folder with what is in it, and says yes to it. */
export async function remove(page, name) {
  await ask(page, name, "Remove")
  const dialog = page.getByRole("dialog")
  await dialog.getByRole("button", { name: "Remove", exact: true }).click()
  await dialog.waitFor({ state: "hidden" })
}
