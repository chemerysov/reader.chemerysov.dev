// Moves the page as sites do, with nothing a reader scrolls by.
document.querySelector("#back").addEventListener("click", () => history.back())
document
  .querySelector("#top")
  .addEventListener("click", () => scrollTo({ top: 0, behavior: "smooth" }))
