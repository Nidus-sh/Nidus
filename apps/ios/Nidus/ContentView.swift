import SwiftUI

struct ContentView: View {
    var body: some View {
        ContentUnavailableView(
            "Nidus",
            systemImage: "shippingbox",
            description: Text("Built by IT, for IT.")
        )
    }
}

#Preview {
    ContentView()
}
