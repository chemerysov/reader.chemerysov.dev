const slides = [...document.querySelectorAll(".slide")]
const by = new URLSearchParams(location.search).get("by") ?? "buttons"
let at = 0
// Two of the slides within one, as some decks have them.
const stack = document.createElement("article")
if (by === "nested") {
  stack.className = "slide"
  slides[1].before(stack)
  stack.append(slides[1], slides[2])
}
const show = (to) => {
  at = Math.min(Math.max(to, 0), slides.length - 1)
  slides.forEach((slide, i) => {
    slide.classList.toggle("on", i === at)
    slide.setAttribute("aria-hidden", String(i !== at))
    slide.inert = i !== at
  })
  stack.classList.toggle("on", at === 1 || at === 2)
  stack.setAttribute("aria-hidden", String(at !== 1 && at !== 2))
}
show(0)
window.turnTo = show
if (by === "buttons") {
  const nav = document.createElement("nav")
  nav.setAttribute("aria-controls", "stage")
  nav.innerHTML = `<ol>${"<li><button type='button'></button></li>".repeat(4)}</ol><button type="button" aria-label="Contents"></button>`
  document.querySelector("main").append(nav)
  nav
    .querySelectorAll("li button")
    .forEach((button, i) => button.addEventListener("click", () => show(i)))
}
addEventListener("keydown", ({ keyCode }) => {
  if (
    (by === "keys" || by === "nested") &&
    (keyCode === 39 || keyCode === 37)
  ) {
    show(at + keyCode - 38)
  }
})
addEventListener("wheel", ({ deltaY }) => {
  if (by === "wheel") {
    show(at + Math.sign(deltaY))
  }
})
// Whatever scrolls the page is put back, and counted.
window.scrolls = 0
addEventListener("scroll", () => {
  window.scrolls++
  scrollTo(0, 0)
})
