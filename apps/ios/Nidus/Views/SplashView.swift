import SwiftUI

/// Shown while a saved session is restored at launch. It matches the launch screen (`UILaunchScreen` in
/// Nidus-Info.plist: `LaunchMark` centered on `LaunchBackground`), so the system's launch screen flows straight into
/// it with no jump, and nothing says "signing in". A small spinner appears only if restoring takes a while
/// (a slow network), so a quick launch shows the mark alone.
struct SplashView: View {
    @State private var breathing = false
    @State private var slow = false

    var body: some View {
        ZStack {
            Color("LaunchBackground").ignoresSafeArea()
            Image("LaunchMark")
                .accessibilityLabel("Nidus")
                .scaleEffect(breathing ? 1.04 : 1)
                .opacity(breathing ? 1 : 0.9)
            VStack {
                Spacer()
                if slow {
                    ProgressView()
                        .tint(.white.opacity(0.7))
                        .transition(.opacity)
                        .padding(.bottom, 48)
                }
            }
        }
        .ignoresSafeArea()
        .preferredColorScheme(.dark)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Nidus is opening")
        .task {
            withAnimation(.easeInOut(duration: 1.4).repeatForever(autoreverses: true)) { breathing = true }
            try? await Task.sleep(for: .seconds(1.5))
            withAnimation { slow = true }
        }
    }
}

#Preview {
    SplashView()
}
