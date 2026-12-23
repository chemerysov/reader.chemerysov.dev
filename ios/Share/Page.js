// Reads the page open in Safari for the share extension: its title and the
// text of its article, where it marks one, or else of the whole page.
var Page = function () {}
Page.prototype = {
  run: function (given) {
    var main =
      document.querySelector("article") ||
      document.querySelector("main") ||
      document.body
    given.completionFunction({
      title: document.title,
      text: main ? main.innerText : "",
    })
  },
}
var ExtensionPreprocessingJS = new Page()
