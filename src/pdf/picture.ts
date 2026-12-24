// A picture of a page, a photograph or a scan, as a PDF of one page, so
// that it is shown and read as a scanned PDF is.

import { PdfError } from "./engine"

// The longer side of the picture kept, in pixels: enough to recognise print.
const LONGEST = 3000
// A page is this many points wide for each pixel, as a scan at 150 dots an
// inch is.
const POINTS = 72 / 150

/** Whether a file is a picture, by what it says it is or by its name. */
export function isPicture(file: File): boolean {
  return (
    file.type.startsWith("image/") ||
    /\.(?:jpe?g|png|webp|gif|bmp|heic|heif|avif|tiff?)$/i.test(file.name)
  )
}

const sizeOf = (part: string | Blob) =>
  typeof part === "string" ? part.length : part.size

export async function pictureAsPdf(file: Blob): Promise<Blob> {
  let picture: ImageBitmap
  try {
    picture = await createImageBitmap(file)
  } catch {
    throw new PdfError("This browser cannot show this kind of picture.")
  }
  const scale = Math.min(1, LONGEST / Math.max(picture.width, picture.height))
  const width = Math.max(1, Math.round(picture.width * scale))
  const height = Math.max(1, Math.round(picture.height * scale))
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext("2d")
  if (context === null) {
    throw new PdfError("This file could not be opened.")
  }
  // White under a picture that is clear in places.
  context.fillStyle = "#fff"
  context.fillRect(0, 0, width, height)
  context.drawImage(picture, 0, 0, width, height)
  picture.close()
  const jpeg = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, "image/jpeg", 0.9)
  })
  if (jpeg === null) {
    throw new PdfError("This file could not be opened.")
  }
  const w = (width * POINTS).toFixed(2)
  const h = (height * POINTS).toFixed(2)
  const draw = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`
  const objects: (string | Blob)[][] = [
    ["<< /Type /Catalog /Pages 2 0 R >>"],
    ["<< /Type /Pages /Kids [3 0 R] /Count 1 >>"],
    [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>`,
    ],
    [`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`],
    [
      `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.size} >>\nstream\n`,
      jpeg,
      "\nendstream",
    ],
  ]
  // The file, with where each of its objects starts for the table at its end.
  const parts: (string | Blob)[] = ["%PDF-1.4\n"]
  let at = sizeOf(parts[0]!)
  const starts: number[] = []
  objects.forEach((object, index) => {
    starts.push(at)
    for (const part of [`${index + 1} 0 obj\n`, ...object, "\nendobj\n"]) {
      parts.push(part)
      at += sizeOf(part)
    }
  })
  parts.push(
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${starts
      .map((start) => `${String(start).padStart(10, "0")} 00000 n \n`)
      .join(
        ""
      )}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${at}\n%%EOF\n`
  )
  return new Blob(parts, { type: "application/pdf" })
}
