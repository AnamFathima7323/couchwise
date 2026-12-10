// Draws the Chrome Web Store and Edge Add-ons images from the README screenshots and the icon.
// macOS only (CoreGraphics and AppKit, no other libraries).
//
//   swift scripts/make_store_images.swift
//
// Writes store/images/: four 1280x800 screenshots with a caption, the 440x280 small promo
// tile, the 1400x560 marquee tile and a 300x300 logo.
import AppKit
import Foundation

let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
let shots = root.appendingPathComponent("docs/screenshots")
let out = root.appendingPathComponent("store/images")
try FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)

func color(_ hex: UInt32, _ a: CGFloat = 1) -> NSColor {
  NSColor(srgbRed: CGFloat((hex >> 16) & 0xff) / 255, green: CGFloat((hex >> 8) & 0xff) / 255, blue: CGFloat(hex & 0xff) / 255, alpha: a)
}
let bg = color(0x121217), panel = color(0x1b1b23), text = color(0xececf1), muted = color(0xa2a2b0), accent = color(0x7c5cff), accent2 = color(0x9d85ff)

/** Draws into a fresh bitmap of exactly w x h pixels (no Retina doubling) and saves a PNG. */
func render(_ name: String, _ w: Int, _ h: Int, _ draw: (CGRect) -> Void) {
  let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: w, pixelsHigh: h, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
  rep.size = NSSize(width: w, height: h)
  NSGraphicsContext.saveGraphicsState()
  NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
  NSGraphicsContext.current!.imageInterpolation = .high
  draw(CGRect(x: 0, y: 0, width: w, height: h))
  NSGraphicsContext.restoreGraphicsState()
  try! rep.representation(using: .png, properties: [:])!.write(to: out.appendingPathComponent(name))
  print("wrote store/images/\(name) \(w)x\(h)")
}

func fill(_ r: CGRect, _ c: NSColor, radius: CGFloat = 0) {
  c.setFill()
  NSBezierPath(roundedRect: r, xRadius: radius, yRadius: radius).fill()
}

func say(_ s: String, _ size: CGFloat, _ c: NSColor, weight: NSFont.Weight = .regular, at p: CGPoint) {
  (s as NSString).draw(at: p, withAttributes: [.font: NSFont.systemFont(ofSize: size, weight: weight), .foregroundColor: c])
}

func width(_ s: String, _ size: CGFloat, weight: NSFont.Weight = .regular) -> CGFloat {
  (s as NSString).size(withAttributes: [.font: NSFont.systemFont(ofSize: size, weight: weight)]).width
}

/** The icon: a violet rounded square with a white five-point star, as in scripts/make_icons.py. */
func icon(in r: CGRect) {
  fill(r, accent, radius: r.width * 0.22)
  let c = CGPoint(x: r.midX, y: r.midY - r.height * 0.02)
  let star = NSBezierPath()
  for i in 0..<10 {
    let rad = (i % 2 == 0 ? 0.34 : 0.15) * r.width
    let a = CGFloat.pi / 2 + CGFloat(i) * CGFloat.pi / 5
    let pt = CGPoint(x: c.x + rad * cos(a), y: c.y + rad * sin(a))
    i == 0 ? star.move(to: pt) : star.line(to: pt)
  }
  star.close()
  NSColor.white.setFill()
  star.fill()
}

/** Fits an image inside a box, keeping its shape, with rounded corners. */
func place(_ img: NSImage, in box: CGRect) {
  let s = min(box.width / img.size.width, box.height / img.size.height)
  let w = img.size.width * s, h = img.size.height * s
  let r = CGRect(x: box.midX - w / 2, y: box.midY - h / 2, width: w, height: h)
  NSGraphicsContext.saveGraphicsState()
  NSBezierPath(roundedRect: r, xRadius: 14, yRadius: 14).addClip()
  img.draw(in: r)
  NSGraphicsContext.restoreGraphicsState()
  color(0x2f2f3b).setStroke()
  let edge = NSBezierPath(roundedRect: r, xRadius: 14, yRadius: 14)
  edge.lineWidth = 2
  edge.stroke()
}

// screenshots: a caption on top, the screenshot below, 1280x800
let captions: [(String, String, String)] = [
  ("picks-and-details.jpg", "Everything on your streaming services, with real ratings", "IMDb and Rotten Tomatoes on every title, and every episode's rating in one grid"),
  ("personal-picks.jpg", "Picks for each profile, and why", "Import a profile's history once: titles are ranked by how well they fit, \"because you watched\" included"),
  ("title-details.jpg", "Know before you start", "Scores, awards, tags and episode ratings for any film or show"),
  ("import-profile.jpg", "Private by design", "No account and no server: your history, profiles and keys stay in your browser"),
]
for (i, (file, title, sub)) in captions.enumerated() {
  let img = NSImage(contentsOf: shots.appendingPathComponent(file))!
  render("screenshot-\(i + 1).png", 1280, 800) { r in
    fill(r, bg)
    say(title, 34, text, weight: .bold, at: CGPoint(x: 56, y: 736))
    say(sub, 19, muted, at: CGPoint(x: 56, y: 702))
    place(img, in: CGRect(x: 40, y: 28, width: 1200, height: 652))
  }
}

// small promo tile, 440x280
render("promo-small-440x280.png", 440, 280) { r in
  fill(r, bg)
  fill(CGRect(x: 0, y: 0, width: 440, height: 6), accent)
  icon(in: CGRect(x: 32, y: 150, width: 84, height: 84))
  say("Couchwise", 40, text, weight: .bold, at: CGPoint(x: 132, y: 176))
  say("Ratings and picks for what", 21, muted, at: CGPoint(x: 34, y: 96))
  say("streams on your services", 21, muted, at: CGPoint(x: 34, y: 68))
  say("IMDb · Rotten Tomatoes · episodes", 15, accent2, weight: .semibold, at: CGPoint(x: 34, y: 30))
}

// marquee promo tile, 1400x560
let hero = NSImage(contentsOf: shots.appendingPathComponent("picks-and-details.jpg"))!
render("promo-marquee-1400x560.png", 1400, 560) { r in
  fill(r, bg)
  icon(in: CGRect(x: 70, y: 340, width: 120, height: 120))
  say("Couchwise", 64, text, weight: .bold, at: CGPoint(x: 70, y: 236))
  say("Ratings and picks for what", 28, muted, at: CGPoint(x: 72, y: 178))
  say("is streaming in your country", 28, muted, at: CGPoint(x: 72, y: 140))
  say("Free · open source · no account", 22, accent2, weight: .semibold, at: CGPoint(x: 72, y: 76))
  place(hero, in: CGRect(x: 620, y: 40, width: 740, height: 480))
}

// logo, 300x300 (Edge)
render("logo-300.png", 300, 300) { r in
  icon(in: r)
}
