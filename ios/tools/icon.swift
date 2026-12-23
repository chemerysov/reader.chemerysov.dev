// Draws the app's icon, the web app's mark on its own colour, into the
// asset catalog:
//
//   swift ./tools/icon.swift

import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

let side = 1024
// Without transparency, which an app's icon may not have.
let context = CGContext(
    data: nil, width: side, height: side, bitsPerComponent: 8, bytesPerRow: 0,
    space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
// The mark is drawn on a square of 24, as `public/favicon.svg` is; the
// system rounds the icon's corners itself.
let unit = Double(side) / 24
context.setFillColor(red: 0x5d / 255.0, green: 0x63 / 255.0, blue: 0xcd / 255.0, alpha: 1)
context.fill(CGRect(x: 0, y: 0, width: side, height: side))
context.setFillColor(red: 0xfc / 255.0, green: 0xfc / 255.0, blue: 0xfc / 255.0, alpha: 1)
for (x, y, height) in [(6.25, 9.0, 6.0), (10.75, 6.0, 12.0), (15.25, 8.0, 8.0)] {
    // Its lines start from the top, and this canvas from the bottom.
    let bar = CGRect(x: x * unit, y: (24 - y - height) * unit, width: 2.5 * unit, height: height * unit)
    context.addPath(CGPath(roundedRect: bar, cornerWidth: 1.25 * unit, cornerHeight: 1.25 * unit, transform: nil))
}
context.fillPath()
let file = URL(filePath: "App/Assets.xcassets/AppIcon.appiconset/icon.png")
let destination = CGImageDestinationCreateWithURL(file as CFURL, UTType.png.identifier as CFString, 1, nil)!
CGImageDestinationAddImage(destination, context.makeImage()!, nil)
guard CGImageDestinationFinalize(destination) else { fatalError("The icon could not be written.") }
