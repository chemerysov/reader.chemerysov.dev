// Reads the page open in Safari for the share extension: the page as HTML,
// which Reader makes into text as it does a saved page, with its title and
// its text as they are for a page that gives no HTML.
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
      html: document.documentElement ? document.documentElement.outerHTML : "",
    })
  },
}
var ExtensionPreprocessingJS = new Page()
