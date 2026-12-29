import ReaderCore
import SwiftUI

/// The page of a website, read where it stands.
struct SiteReadingView: View {
    let site: Site
    let bottom: Double

    var body: some View {
        Page(site: site, bottom: bottom)
            .overlay(alignment: .top) {
                if site.loading, site.failure == nil {
                    ProgressView(value: site.progress).progressViewStyle(.linear)
                        .accessibilityIdentifier("loading")
                }
            }
            .overlay {
                if let failure = site.failure {
                    ContentUnavailableView {
                        Label(Address.site(site.address), systemImage: "globe")
                    } description: {
                        Text(failure)
                    } actions: {
                        Button("Try again") { site.reload() }.buttonStyle(.bordered)
                    }
                    .background(Color(uiColor: .systemBackground))
                }
            }
    }

    private struct Page: UIViewRepresentable {
        @Environment(SettingsStore.self) private var settings
        let site: Site
        let bottom: Double

        func makeUIView(context: Context) -> SiteView {
            site.appear()
            return site.view
        }

        func updateUIView(_ view: SiteView, context: Context) {
            view.scrollView.contentInset.bottom = bottom
            view.scrollView.verticalScrollIndicatorInsets.bottom = bottom
            site.size = settings.siteSize
        }

        func makeCoordinator() -> Site { site }

        static func dismantleUIView(_ view: SiteView, coordinator: Site) { coordinator.disappear() }
    }
}

/// What is done with the page of a website as a whole.
struct SiteMenu: View {
    let site: Site

    var body: some View {
        Menu("Website", systemImage: "globe") {
            ControlGroup {
                Button("Back", systemImage: "chevron.backward") { site.goBack() }.disabled(!site.canGoBack)
                Button("Forward", systemImage: "chevron.forward") { site.goForward() }.disabled(!site.canGoForward)
                Button("Reload", systemImage: "arrow.clockwise") { site.reload() }
            }
            Link(destination: site.address) { Label("Open in browser", systemImage: "safari") }
            ShareLink(item: site.address)
        }
        .accessibilityIdentifier("website")
    }
}
