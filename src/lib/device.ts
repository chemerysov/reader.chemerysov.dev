// The browser says so itself where it can; an iPad says it is a Mac, and is
// told by its touch screen.
const agent = navigator.userAgent
const mobile =
  "userAgentData" in navigator &&
  typeof navigator.userAgentData === "object" &&
  navigator.userAgentData !== null &&
  "mobile" in navigator.userAgentData &&
  navigator.userAgentData.mobile === true

/** A phone or tablet. */
export const handheld =
  mobile ||
  /Android|iPhone|iPad|iPod/.test(agent) ||
  (agent.includes("Macintosh") && navigator.maxTouchPoints > 1)
