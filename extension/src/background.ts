// The extension's background script: starts and ends a reading of the tab in
// front when the toolbar button, its key or the page menu's entry is pressed,
// and keeps the page that makes the speech open.

import type { ToBackground, ToPage } from "./protocol"

const SELECTION = "selection"

let opening: Promise<void> | null = null

/** Opens the page that makes and plays the speech, unless it is open. */
async function wake() {
  if (await chrome.offscreen.hasDocument()) {
    return
  }
  // Two presses at once open it once.
  opening ??= chrome.offscreen
    .createDocument({
      url: "offscreen.html",
      // With a second reason Chrome does not close the page after half a
      // minute of silence, which a paused reading would not survive.
      reasons: ["AUDIO_PLAYBACK", "WORKERS"],
      justification:
        "Runs the speech models in a worker and plays the speech they make.",
    })
    .finally(() => {
      opening = null
    })
  await opening
}

/** Says for a few seconds, on the button, that the tab cannot be read. */
async function refuse(tabId: number) {
  await chrome.action.setBadgeBackgroundColor({ tabId, color: "#6366f1" })
  await chrome.action.setBadgeText({ tabId, text: "!" })
  await chrome.action.setTitle({
    tabId,
    title: "Reader cannot read this page",
  })
  setTimeout(() => {
    // The tab may be closed by then.
    chrome.action.setBadgeText({ tabId, text: "" }).catch(() => undefined)
    chrome.action
      .setTitle({ tabId, title: "Read this page aloud" })
      .catch(() => undefined)
  }, 4000)
}

async function press(tab: chrome.tabs.Tab | undefined, what: ToPage["what"]) {
  const tabId = tab?.id
  if (tabId === undefined) {
    return
  }
  const message: ToPage = { type: "press", what }
  try {
    await wake()
    try {
      await chrome.tabs.sendMessage(tabId, message)
    } catch {
      // Nothing in the tab listens yet: the script is put in it now.
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ["content.js"],
      })
      await chrome.tabs.sendMessage(tabId, message)
    }
  } catch {
    // Chrome's own pages, the Web Store and its PDF viewer take no script.
    await refuse(tabId)
  }
}

chrome.action.onClicked.addListener((tab) => void press(tab, "action"))

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: SELECTION,
    title: "Read selection aloud",
    contexts: ["selection"],
  })
})

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === SELECTION) {
    void press(tab, "selection")
  }
})

chrome.runtime.onMessage.addListener(
  (message: ToBackground, _sender, respond) => {
    // A page of another site may not open one of the extension's itself.
    if (message.type === "licences") {
      void chrome.tabs.create({ url: chrome.runtime.getURL("licenses.txt") })
      return false
    }
    void wake().then(
      () => respond(true),
      () => respond(false)
    )
    // The answer comes later.
    return true
  }
)
