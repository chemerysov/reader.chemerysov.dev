const track = document.querySelector(".track")
let at = 1
const show = (to) => {
  at = Math.min(Math.max(to, 1), 3)
  track.style.transform = `translateX(${at * -600}px)`
}
show(1)
document
  .querySelector("[aria-label=Previous]")
  .addEventListener("click", () => show(at - 1))
document
  .querySelector("[aria-label=Next]")
  .addEventListener("click", () => show(at + 1))
window.bought = 0
track.addEventListener("click", () => window.bought++)
const tall = document.querySelector(".tall")
addEventListener("scroll", () => {
  const box = tall.getBoundingClientRect()
  const share = Math.min(Math.max(-box.top / (box.height - innerHeight), 0), 1)
  document.querySelector(".drawn").style.transform =
    `translateX(${share * -200}vw)`
})
