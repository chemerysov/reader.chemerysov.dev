// A player as sites have them: its buttons play and pause, and so does Space
// anywhere on the page, on the key's way down or, as some do, on its way up.
window.presses = 0
const play = () => {
  window.presses++
}
for (const button of document.querySelectorAll("#play, #drawn")) {
  button.addEventListener("click", play)
}
for (const type of ["keydown", "keyup"]) {
  document.addEventListener(type, (event) => {
    if (event.key === " " && !event.target.matches("#play, #note")) {
      play()
    }
  })
}
