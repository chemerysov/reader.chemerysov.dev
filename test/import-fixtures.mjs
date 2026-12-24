// Makes the files the importers are tested on, `test/fixtures/import/`, from
// `source.html` there and from what is written below. They are committed;
// run this again only to change them. It needs LibreOffice (`soffice`),
// macOS (`textutil`, `iconv`), Kindle Previewer (for `kindlegen`) and
// Playwright's Chromium.
//
//   node ./test/import-fixtures.mjs

import { execFileSync } from "node:child_process"
import {
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

import { strToU8, zipSync } from "fflate"
import { chromium } from "playwright"

const OUT = resolve("./test/fixtures/import")
const SOURCE = join(OUT, "source.html")
const work = mkdtempSync(join(tmpdir(), "reader-import-"))
const write = (name, data) => writeFileSync(join(OUT, name), data)
// The picture every fixture shows, which `source.html` holds in itself.
const PICTURE = readFileSync(join(OUT, "lamp.png"))
const SEEN = "The lighthouse, seen from the shore"
const run = (command, args) =>
  execFileSync(command, args, { stdio: ["ignore", "ignore", "inherit"] })

// LibreOffice and TextEdit's converter, each writing the formats it knows.
for (const format of ["docx", "odt", "rtf", "doc"]) {
  run("soffice", [
    "--headless",
    "--infilter=HTML (StarWriter)",
    "--convert-to",
    format,
    "--outdir",
    work,
    SOURCE,
  ])
  renameSync(join(work, `source.${format}`), join(OUT, `lamp.${format}`))
}
for (const format of ["rtf", "docx", "webarchive"]) {
  run("textutil", [
    "-convert",
    format,
    "-output",
    join(OUT, `lamp-textedit.${format}`),
    SOURCE,
  ])
}

// An EPUB 3 with what books have: a cover page, a table of contents that is
// itself a page, two chapters in one file, a note and a page number.
const xhtml = (title, body) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en">
<head><title>${title}</title><link rel="stylesheet" href="style.css"/></head>
<body>
${body}
</body>
</html>`
const chapters = {
  // The cover as books often set it: a picture inside a drawing.
  "cover.xhtml": xhtml(
    "Cover",
    `<div><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 96 64"><image width="96" height="64" xlink:href="images/lamp.png"/></svg></div>`
  ),
  "nav.xhtml": xhtml(
    "Contents",
    `<nav epub:type="toc"><h1>Contents</h1><ol>
<li><a href="one.xhtml">The Lamp Room</a></li>
<li><a href="two.xhtml#carried">What she carried</a>
  <ol><li><a href="two.xhtml#table">The table by the stair</a></li></ol></li>
<li><a href="three%20more.xhtml">Другою мовою</a></li>
</ol></nav>`
  ),
  "one.xhtml": xhtml(
    "The Lamp Room",
    `<h1>The Lamp Room</h1>
<p>Every evening the keeper climbed <b>ninety-four steps</b> to the lamp room.<a epub:type="noteref" href="#n1">1</a> She said it was <i>the quietest place</i> on the coast, and she was right.</p>
<aside epub:type="footnote" id="n1"><p>The stair was rebuilt in 1911.</p></aside>
<p><img src="images/lamp.png" alt="${SEEN}"/></p>
<p>A missing picture is passed over.<img src="images/none.png" alt="image"/></p>
<p>The glass was cleaned<span epub:type="pagebreak" id="p2" title="2">2</span> before dusk.<sup><a href="#n2">2</a></sup></p>
<p style="display:none">Hidden from readers.</p>`
  ),
  "two.xhtml": xhtml(
    "What she carried",
    `<h2 id="carried">What she carried</h2>
<ul><li>A tin of oil</li><li>Two clean rags<ul><li>One for the glass</li><li>One for the brass</li></ul></li><li>The log book</li></ul>
<p>The log had three rules:</p>
<ol><li>Write the hour.</li><li>Write the weather.</li><li>Never write a guess.</li></ol>
<section><h2 id="table">The table by the stair</h2>
<table><tr><th>Month</th><th>Nights lit</th></tr><tr><td>March</td><td>31</td></tr><tr><td>April</td><td>30</td></tr></table>
<blockquote><p>A light that is seen from the sea is never seen from the shore.</p></blockquote></section>`
  ),
  "two-more.xhtml": xhtml(
    "More",
    `<p>She wrote 2 * 3 = 6 in the margin once, and a note that read [see page 4](not a link). The harbour office kept its records at <a href="https://example.com/harbour">the harbour archive</a>.</p>`
  ),
  "three more.xhtml": xhtml(
    "Другою мовою",
    `<h2>Другою мовою</h2>
<p>Щовечора вона піднімалася сходами до лампи. Το φως φαίνεται από τη θάλασσα.</p>`
  ),
}
const manifest = Object.keys(chapters)
  .map(
    (name, index) =>
      `<item id="c${index}" href="${encodeURI(name)}" media-type="application/xhtml+xml"${name === "nav.xhtml" ? ' properties="nav"' : ""}/>`
  )
  .join("\n")
const spine = Object.keys(chapters)
  .map((_, index) => `<itemref idref="c${index}"/>`)
  .join("\n")
const opf = (version, extra) => `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="${version}" unique-identifier="id">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="id">urn:uuid:5a0d3c1e-4f0b-4c56-9a51-3d2a7d5e9f10</dc:identifier>
<dc:title>The Lamp Room</dc:title>
<dc:creator>Reader Fixtures</dc:creator>
<dc:language>en</dc:language>
<meta property="dcterms:modified">2026-12-24T00:00:00Z</meta>
</metadata>
<manifest>
${manifest}
<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
<item id="css" href="style.css" media-type="text/css"/>
<item id="lamp" href="images/lamp.png" media-type="image/png"/>
</manifest>
<spine toc="ncx">
${spine}
</spine>
${extra}
</package>`
const ncx = `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
<head><meta name="dtb:uid" content="urn:uuid:5a0d3c1e-4f0b-4c56-9a51-3d2a7d5e9f10"/></head>
<docTitle><text>The Lamp Room</text></docTitle>
<navMap>
<navPoint id="a" playOrder="1"><navLabel><text>The Lamp Room</text></navLabel><content src="one.xhtml"/></navPoint>
<navPoint id="b" playOrder="2"><navLabel><text>What she carried</text></navLabel><content src="two.xhtml#carried"/>
<navPoint id="c" playOrder="3"><navLabel><text>The table by the stair</text></navLabel><content src="two.xhtml#table"/></navPoint></navPoint>
<navPoint id="d" playOrder="4"><navLabel><text>Другою мовою</text></navLabel><content src="three%20more.xhtml"/></navPoint>
</navMap>
</ncx>`
const container = `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`
function epub({ version, nav, more = {} }) {
  const files = {
    mimetype: [strToU8("application/epub+zip"), { level: 0 }],
    "META-INF/container.xml": strToU8(container),
    "OEBPS/content.opf": strToU8(
      opf(version, "").replace(nav ? "" : ' properties="nav"', "")
    ),
    "OEBPS/toc.ncx": strToU8(ncx),
    "OEBPS/style.css": strToU8("body { font-family: serif }"),
    "OEBPS/images/lamp.png": [new Uint8Array(PICTURE), { level: 0 }],
  }
  for (const [name, text] of Object.entries(chapters)) {
    if (nav || name !== "nav.xhtml") {
      files[`OEBPS/${name}`] = strToU8(text)
    }
  }
  for (const [name, text] of Object.entries(more)) {
    files[name] = strToU8(text)
  }
  return zipSync(files)
}
write("lamp.epub", epub({ version: "3.0", nav: true }))
// The older kind has no page of contents, only the NCX.
writeFileSync(
  join(OUT, "lamp-epub2.epub"),
  epub({ version: "2.0", nav: false })
)
// One locked to a seller's app says so in a file of its own.
write(
  "locked.epub",
  epub({
    version: "3.0",
    nav: true,
    more: {
      "META-INF/encryption.xml": `<?xml version="1.0"?>
<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#">
<enc:EncryptedData><enc:EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/>
<enc:CipherData><enc:CipherReference URI="OEBPS/one.xhtml"/></enc:CipherData></enc:EncryptedData>
</encryption>`,
    },
  })
)

// Kindle's own tool makes a file that holds both of Kindle's formats.
const kindlegen =
  "/Applications/Kindle Previewer 4.app/Contents/Resources/KFXGen/bin/kindlegen"
writeFileSync(join(work, "lamp.epub"), readFileSync(join(OUT, "lamp.epub")))
try {
  execFileSync(kindlegen, [join(work, "lamp.epub"), "-dont_append_source"], {
    stdio: "ignore",
  })
} catch {
  // It exits with 1 for a warning, such as a book with no cover.
}
renameSync(join(work, "lamp.mobi"), join(OUT, "lamp.mobi"))

write(
  "lamp.fb2",
  `<?xml version="1.0" encoding="utf-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink">
<description><title-info>
<genre>prose</genre>
<author><first-name>Reader</first-name><last-name>Fixtures</last-name></author>
<book-title>The Lamp Room</book-title>
<lang>en</lang>
</title-info></description>
<body>
<title><p>The Lamp Room</p></title>
<epigraph><p>A light that is seen from the sea is never seen from the shore.</p><text-author>The keeper</text-author></epigraph>
<section>
<title><p>The stair</p></title>
<p>Every evening the keeper climbed <strong>ninety-four steps</strong> to the lamp room.<a l:href="#n1" type="note">[1]</a> She said it was <emphasis>the quietest place</emphasis> on the coast, and she was right.</p>
<empty-line/>
<image l:href="#lamp.png"/>
<subtitle>A verse from the log</subtitle>
<poem><stanza><v>The hour is late,</v><v>the weather fair.</v></stanza></poem>
<section><title><p>Другою мовою</p></title>
<p>Щовечора вона піднімалася сходами до лампи.</p></section>
</section>
<section>
<title><p>The table by the stair</p></title>
<table><tr><th>Month</th><th>Nights lit</th></tr><tr><td>March</td><td>31</td></tr></table>
<p>The harbour office kept its records at <a l:href="https://example.com/harbour">the harbour archive</a>.</p>
</section>
</body>
<body name="notes"><section id="n1"><title><p>1</p></title><p>The stair was rebuilt in 1911.</p></section></body>
<binary id="lamp.png" content-type="image/png">${PICTURE.toString("base64")}</binary>
</FictionBook>`
)
write(
  "lamp.fb2.zip",
  zipSync({ "lamp.fb2": readFileSync(join(OUT, "lamp.fb2")) })
)

// A presentation of two slides, written by hand; LibreOffice then makes
// the OpenDocument one from it.
const A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
const P = 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
const R =
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
const shape = (id, place, body) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="s${id}"/><p:cNvSpPr/><p:nvPr>${place}</p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/>${body}</p:txBody></p:sp>`
const slideXml = (shapes) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld ${A} ${P} ${R}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shapes}</p:spTree></p:cSld></p:sld>`
const rels = (entries) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${entries}</Relationships>`
const layoutRel = rels(
  `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>`
)
write(
  "lamp.pptx",
  zipSync({
    "[Content_Types].xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/><Override PartName="/ppt/slides/slide2.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`
    ),
    "_rels/.rels": strToU8(
      rels(
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>`
      )
    ),
    "docProps/core.xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>The Lamp Room</dc:title><dc:creator>Reader Fixtures</dc:creator></cp:coreProperties>`
    ),
    "ppt/presentation.xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentation ${A} ${P} ${R}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="rId3"/><p:sldId id="257" r:id="rId2"/></p:sldIdLst><p:sldSz cx="9144000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`
    ),
    // The second slide is listed first in the file, and shown second.
    "ppt/_rels/presentation.xml.rels": strToU8(
      rels(
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/><Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>`
      )
    ),
    "ppt/slides/slide1.xml": strToU8(
      slideXml(
        shape(
          2,
          '<p:ph type="title"/>',
          "<a:p><a:r><a:t>The Lamp Room</a:t></a:r></a:p>"
        ) +
          shape(
            3,
            '<p:ph idx="1"/>',
            '<a:p><a:r><a:t>A tin of oil</a:t></a:r></a:p><a:p><a:r><a:t>Two clean rags</a:t></a:r></a:p><a:p><a:pPr lvl="1"/><a:r><a:t>One for the glass</a:t></a:r></a:p><a:p><a:r><a:rPr b="1"/><a:t>The log book</a:t></a:r></a:p>'
          ) +
          shape(
            4,
            '<p:ph type="sldNum" idx="12"/>',
            '<a:p><a:fld type="slidenum"><a:t>1</a:t></a:fld></a:p>'
          )
      )
    ),
    "ppt/slides/slide2.xml": strToU8(
      slideXml(
        shape(
          2,
          "",
          "<a:p><a:r><a:t>Щовечора вона піднімалася сходами до лампи.</a:t></a:r></a:p>"
        ) +
          `<p:pic><p:nvPicPr><p:cNvPr id="6" name="Picture" descr="${SEEN}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="609600"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>` +
          `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="5" name="t"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="0" y="0"/><a:ext cx="100" cy="100"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/><a:tblGrid><a:gridCol w="50"/><a:gridCol w="50"/></a:tblGrid><a:tr h="10"><a:tc><a:txBody><a:bodyPr/><a:p><a:r><a:t>Month</a:t></a:r></a:p></a:txBody></a:tc><a:tc><a:txBody><a:bodyPr/><a:p><a:r><a:t>Nights lit</a:t></a:r></a:p></a:txBody></a:tc></a:tr><a:tr h="10"><a:tc><a:txBody><a:bodyPr/><a:p><a:r><a:t>March</a:t></a:r></a:p></a:txBody></a:tc><a:tc><a:txBody><a:bodyPr/><a:p><a:r><a:t>31</a:t></a:r></a:p></a:txBody></a:tc></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`
      )
    ),
    "ppt/slides/_rels/slide1.xml.rels": strToU8(layoutRel),
    "ppt/slides/_rels/slide2.xml.rels": strToU8(
      rels(
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/>`
      )
    ),
    "ppt/media/image1.png": new Uint8Array(PICTURE),
    "ppt/slideLayouts/slideLayout1.xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldLayout ${A} ${P} ${R}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld></p:sldLayout>`
    ),
    "ppt/slideLayouts/_rels/slideLayout1.xml.rels": strToU8(
      rels(
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>`
      )
    ),
    "ppt/slideMasters/slideMaster1.xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldMaster ${A} ${P} ${R}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`
    ),
    "ppt/slideMasters/_rels/slideMaster1.xml.rels": strToU8(
      rels(
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>`
      )
    ),
    "ppt/theme/theme1.xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:theme ${A} name="t"><a:themeElements><a:clrScheme name="c"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="000000"/></a:dk2><a:lt2><a:srgbClr val="FFFFFF"/></a:lt2><a:accent1><a:srgbClr val="5D63CD"/></a:accent1><a:accent2><a:srgbClr val="5D63CD"/></a:accent2><a:accent3><a:srgbClr val="5D63CD"/></a:accent3><a:accent4><a:srgbClr val="5D63CD"/></a:accent4><a:accent5><a:srgbClr val="5D63CD"/></a:accent5><a:accent6><a:srgbClr val="5D63CD"/></a:accent6><a:hlink><a:srgbClr val="0000FF"/></a:hlink><a:folHlink><a:srgbClr val="800080"/></a:folHlink></a:clrScheme><a:fontScheme name="f"><a:majorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="m"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`
    ),
  })
)
try {
  run("soffice", [
    "--headless",
    "--convert-to",
    "odp",
    "--outdir",
    OUT,
    join(OUT, "lamp.pptx"),
  ])
} catch {
  console.warn(
    "LibreOffice did not read the presentation; lamp.odp is as it was."
  )
}

// A page as Chromium saves it in one file.
const browser = await chromium.launch()
const page = await browser.newPage()
// Its picture comes from an address, as a page's pictures do.
await page.route("https://fixture.test/lamp.png", (route) =>
  route.fulfill({ contentType: "image/png", body: PICTURE })
)
await page.setContent(
  readFileSync(SOURCE, "utf8")
    .replace(/src="data:[^"]+"/, 'src="https://fixture.test/lamp.png"')
    .replace(
      "<body>",
      `<body><header><nav><a href="/">Home</a> <a href="/about">About the site</a></nav></header><main><article>`
    )
    .replace(
      "</body>",
      `</article><aside>Related pages</aside></main><footer>Site footer</footer></body>`
    ),
  { waitUntil: "load" }
)
const session = await page.context().newCDPSession(page)
const { data } = await session.send("Page.captureSnapshot", { format: "mhtml" })
await browser.close()
write("lamp.mhtml", data)

write(
  "lamp.eml",
  [
    "From: =?UTF-8?B?0J7Qu9C10L3QsA==?= Keeper <keeper@example.com>",
    "To: office@example.com",
    "Subject: =?UTF-8?Q?The_lamp_room=2C_ninety-four_steps?=",
    "Date: Thu, 24 Dec 2026 10:00:00 +0000",
    "MIME-Version: 1.0",
    'Content-Type: multipart/alternative; boundary="b1"',
    "",
    "--b1",
    'Content-Type: text/plain; charset="utf-8"',
    "Content-Transfer-Encoding: quoted-printable",
    "",
    "Every evening the keeper climbed ninety-four steps to the lamp room. She s=",
    "aid it was the quietest place on the coast.",
    "",
    "=D0=A9=D0=BE=D0=B2=D0=B5=D1=87=D0=BE=D1=80=D0=B0.",
    "--b1--",
    "",
  ].join("\r\n")
)
write(
  "lamp-plain.eml",
  [
    "From: keeper@example.com",
    "Subject: Log for March",
    "Content-Type: text/plain; charset=windows-1251",
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from([
      0xd9, 0xee, 0xe2, 0xe5, 0xf7, 0xee, 0xf0, 0xe0, 0x20, 0xe2, 0xee, 0xed,
      0xe0, 0x2e,
    ]).toString("base64"),
    "",
  ].join("\r\n")
)

write(
  "lamp.srt",
  `1
00:00:01,000 --> 00:00:03,000
Every evening the keeper climbed

2
00:00:03,000 --> 00:00:05,500
<i>ninety-four steps</i> to the lamp room.

3
00:00:05,500 --> 00:00:07,000
- She said it was quiet.
`
)
write(
  "lamp.vtt",
  `WEBVTT

NOTE made for the tests

intro
00:01.000 --> 00:03.000
<v Keeper>Every evening the keeper climbed

00:03.000 --> 00:05.500 align:start
Every evening the keeper climbed
ninety-four steps to the lamp room.
`
)

// Plain text as older systems wrote it.
const plain =
  "Щовечора вона піднімалася сходами до лампи.\nВона казала, що це найтихіше місце на узбережжі.\n"
writeFileSync(join(work, "plain.txt"), plain)
for (const [name, encoding] of [
  ["lamp-1251.txt", "WINDOWS-1251"],
  ["lamp-koi8.txt", "KOI8-U"],
  ["lamp-utf16.txt", "UTF-16LE"],
]) {
  write(
    name,
    execFileSync("iconv", [
      "-f",
      "UTF-8",
      "-t",
      encoding,
      join(work, "plain.txt"),
    ])
  )
}
write(
  "lamp-1252.txt",
  Buffer.from(
    "Le phare était allumé chaque soir, à la tombée de la nuit.\n",
    "latin1"
  )
)

rmSync(work, { recursive: true })
