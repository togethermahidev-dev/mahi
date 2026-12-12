import ExpoModulesCore
import UIKit
import UniformTypeIdentifiers

/// The invite card the app asks for (ui/src/lib/socialInvite.ts `storyCard`): words, Mahi's type
/// and colours, sizes in points. Every value comes from the app's tokens.
struct StoryCard: Record {
  @Field var title: String = ""
  @Field var line: String = ""
  @Field var titleFont: String = ""
  @Field var lineFont: String = ""
  @Field var titleSize: Double = 0
  @Field var lineSize: Double = 0
  @Field var width: Double = 0
  @Field var height: Double = 0
  @Field var radius: Double = 0
  @Field var padding: Double = 0
  @Field var cardColor: String = ""
  @Field var textColor: String = ""
  @Field var topColor: String = ""
  @Field var bottomColor: String = ""
}

/// Invites straight to Instagram (switch `social-invites`, decision #253).
///
/// iPhone: Meta's "Sharing to Stories". The card is drawn here, put on the clipboard under
/// Instagram's own keys with the story's background colours, and Instagram's story composer is
/// opened at `instagram-stories://share?source_application=<Meta app id>`. The invite link rides
/// along as plain text in the same clipboard item, so it can be pasted into a link sticker (an
/// app can't add a link sticker itself). Everything on the clipboard expires after 5 minutes, as
/// Meta's sample does. Needs `instagram-stories` in LSApplicationQueriesSchemes (./app.plugin.js).
public class MahiSocialShareModule: Module {
  static let stickerKey = "com.instagram.sharedSticker.stickerImage"
  static let topColorKey = "com.instagram.sharedSticker.backgroundTopColor"
  static let bottomColorKey = "com.instagram.sharedSticker.backgroundBottomColor"
  static let clipboardLife: TimeInterval = 5 * 60

  public func definition() -> ModuleDefinition {
    Name("MahiSocialShare")

    // False when Instagram isn't on the phone: nothing is put on the clipboard then.
    AsyncFunction("shareInstagramStory") { (url: String, link: String, card: StoryCard, promise: Promise) in
      guard let target = URL(string: url), UIApplication.shared.canOpenURL(target) else {
        promise.resolve(false)
        return
      }
      guard let sticker = Self.draw(card).pngData() else {
        promise.reject("ERR_STICKER", "The invite card could not be drawn")
        return
      }
      let item: [String: Any] = [
        Self.stickerKey: sticker,
        Self.topColorKey: card.topColor,
        Self.bottomColorKey: card.bottomColor,
        UTType.utf8PlainText.identifier: link,
      ]
      UIPasteboard.general.setItems(
        [item],
        options: [
          .localOnly: true,
          .expirationDate: Date().addingTimeInterval(Self.clipboardLife),
        ]
      )
      UIApplication.shared.open(target, options: [:]) { opened in
        promise.resolve(opened)
      }
    }.runOnQueue(.main)

    // Android only (a chat picker); the iPhone has no such way in.
    AsyncFunction("shareInstagramDirect") { (_: String) -> Bool in
      false
    }
  }

  /// A rounded card: the title over the line, centred, in Mahi's own faces (the phone's own as a
  /// fallback if a face isn't loaded yet). Drawn at the screen's scale so it stays sharp.
  static func draw(_ card: StoryCard) -> UIImage {
    let size = CGSize(width: card.width, height: card.height)
    let format = UIGraphicsImageRendererFormat()
    format.opaque = false
    let renderer = UIGraphicsImageRenderer(size: size, format: format)
    return renderer.image { _ in
      let rect = CGRect(origin: .zero, size: size)
      color(card.cardColor).setFill()
      UIBezierPath(roundedRect: rect, cornerRadius: card.radius).fill()

      let centred = NSMutableParagraphStyle()
      centred.alignment = .center
      centred.lineBreakMode = .byTruncatingTail
      let ink = color(card.textColor)
      let title = NSAttributedString(
        string: card.title,
        attributes: [
          .font: UIFont(name: card.titleFont, size: card.titleSize)
            ?? UIFont.systemFont(ofSize: card.titleSize, weight: .bold),
          .foregroundColor: ink,
          .paragraphStyle: centred,
        ])
      let line = NSAttributedString(
        string: card.line,
        attributes: [
          .font: UIFont(name: card.lineFont, size: card.lineSize)
            ?? UIFont.systemFont(ofSize: card.lineSize, weight: .medium),
          .foregroundColor: ink,
          .paragraphStyle: centred,
        ])
      let width = size.width - card.padding * 2
      let titleHeight = ceil(title.size().height)
      let lineHeight = ceil(line.size().height)
      let top = (size.height - titleHeight - lineHeight) / 2
      title.draw(in: CGRect(x: card.padding, y: top, width: width, height: titleHeight))
      line.draw(in: CGRect(x: card.padding, y: top + titleHeight, width: width, height: lineHeight))
    }
  }

  /// "#RRGGBB" to a colour; anything else reads as black.
  static func color(_ hex: String) -> UIColor {
    let digits = hex.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: "#", with: "")
    guard digits.count == 6, let value = UInt32(digits, radix: 16) else { return .black }
    return UIColor(
      red: CGFloat((value >> 16) & 0xFF) / 255,
      green: CGFloat((value >> 8) & 0xFF) / 255,
      blue: CGFloat(value & 0xFF) / 255,
      alpha: 1
    )
  }
}
