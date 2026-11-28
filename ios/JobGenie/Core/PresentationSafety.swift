import UIKit

@MainActor
enum PresentationSafety {
    static func isBlocked() -> Bool {
        func interacting(_ view: UIView) -> Bool {
            if let scroll = view as? UIScrollView, scroll.isTracking || scroll.isDragging || scroll.isDecelerating { return true }
            if let control = view as? UIControl, control.isTracking { return true }
            return view.subviews.contains(where: interacting)
        }
        func presented(_ controller: UIViewController) -> Bool {
            controller.presentedViewController != nil || controller.children.contains(where: presented)
                || (controller.viewIfLoaded.map(interacting) ?? false)
        }
        return UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows).filter(\.isKeyWindow).contains { window in
            window.rootViewController.map(presented) ?? false
        }
    }
}
