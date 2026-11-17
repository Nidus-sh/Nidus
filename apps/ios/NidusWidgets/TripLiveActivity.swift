import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

/// The GPS trip Live Activity: distance and driving time on the Lock Screen
/// and in the Dynamic Island, with Pause or Resume, Add stop and End.
struct TripLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: TripActivityAttributes.self) { context in
            TripLockScreenView(state: context.state)
                .padding(16)
                .activityBackgroundTint(nil)
        } dynamicIsland: { context in
            let state = context.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Label(TripText.status(state), systemImage: TripText.symbol(state))
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.tint)
                        .padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    TripTimer(state: state)
                        .font(.caption.monospacedDigit())
                        .foregroundStyle(.secondary)
                        .padding(.trailing, 4)
                }
                DynamicIslandExpandedRegion(.center) {
                    Text(TripText.distance(state))
                        .font(.title2.monospacedDigit().weight(.semibold))
                        .contentTransition(.numericText(value: state.distance))
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(spacing: 8) {
                        if let stop = TripText.lastStop(state) {
                            Text(stop).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                        }
                        TripButtons(state: state)
                    }
                }
            } compactLeading: {
                Image(systemName: TripText.symbol(state)).foregroundStyle(.tint)
            } compactTrailing: {
                Text(TripText.shortDistance(state))
                    .font(.caption.monospacedDigit())
                    .contentTransition(.numericText(value: state.distance))
            } minimal: {
                Image(systemName: TripText.symbol(state)).foregroundStyle(.tint)
            }
            .keylineTint(.accentColor)
        }
    }
}

private struct TripLockScreenView: View {
    let state: TripActivityAttributes.ContentState

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline) {
                Label(TripText.status(state), systemImage: TripText.symbol(state))
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.tint)
                Spacer()
                TripTimer(state: state)
                    .font(.subheadline.monospacedDigit())
                    .foregroundStyle(.secondary)
            }
            Text(TripText.distance(state))
                .font(.largeTitle.monospacedDigit().weight(.semibold))
                .contentTransition(.numericText(value: state.distance))
            if let stop = TripText.lastStop(state) {
                Text(stop).font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
            if state.ended {
                Text("Open Nidus to save the trip.").font(.caption).foregroundStyle(.secondary)
            } else {
                TripButtons(state: state)
            }
        }
    }
}

/// Driving time: counts while tracking, holds while paused or ended.
private struct TripTimer: View {
    let state: TripActivityAttributes.ContentState

    var body: some View {
        if let paused = state.pausedAt {
            Text(timerInterval: state.timerStart...max(state.timerStart, paused), pauseTime: paused, countsDown: false)
        } else {
            Text(timerInterval: state.timerStart...Date.distantFuture, countsDown: false)
        }
    }
}

private struct TripButtons: View {
    let state: TripActivityAttributes.ContentState

    var body: some View {
        if !state.ended {
            HStack(spacing: 8) {
                if state.pausedAt == nil {
                    Button(intent: PauseTripIntent()) {
                        Label("Pause", systemImage: "pause.fill").frame(maxWidth: .infinity)
                    }
                } else {
                    Button(intent: ResumeTripIntent()) {
                        Label("Resume", systemImage: "play.fill").frame(maxWidth: .infinity)
                    }
                }
                Button(intent: AddTripStopIntent()) {
                    Label("Stop", systemImage: "mappin.and.ellipse").frame(maxWidth: .infinity)
                }
                .disabled(state.stops >= 10)
                Button(intent: EndTripIntent()) {
                    Label("End", systemImage: "flag.checkered").frame(maxWidth: .infinity)
                }
                .tint(.red)
            }
            .buttonStyle(.bordered)
            .font(.caption.weight(.semibold))
            .labelStyle(.titleAndIcon)
        }
    }
}

private enum TripText {
    static func status(_ state: TripActivityAttributes.ContentState) -> String {
        if state.ended { return "Trip ended" }
        return state.pausedAt == nil ? "Tracking trip" : "Paused"
    }

    static func symbol(_ state: TripActivityAttributes.ContentState) -> String {
        if state.ended { return "flag.checkered" }
        return state.pausedAt == nil ? "car.fill" : "pause.circle.fill"
    }

    static func distance(_ state: TripActivityAttributes.ContentState) -> String {
        "\(state.distance.formatted(.number.precision(.fractionLength(1)))) \(state.unit)"
    }

    static func shortDistance(_ state: TripActivityAttributes.ContentState) -> String {
        state.distance.formatted(.number.precision(.fractionLength(1)))
    }

    static func lastStop(_ state: TripActivityAttributes.ContentState) -> String? {
        guard state.stops > 0 else { return nil }
        let count = state.stops == 1 ? "1 stop" : "\(state.stops) stops"
        guard let name = state.lastStop else { return count }
        return "\(count) · last: \(name)"
    }
}

#Preview("Lock Screen", as: .content, using: TripActivityAttributes(startedAt: .now)) {
    TripLiveActivity()
} contentStates: {
    TripActivityAttributes.ContentState(distance: 12.4, unit: "mi", timerStart: .now.addingTimeInterval(-1500), stops: 1, lastStop: "Main office")
    TripActivityAttributes.ContentState(distance: 12.4, unit: "mi", timerStart: .now.addingTimeInterval(-1500), pausedAt: .now, stops: 2, lastStop: "123 Main St")
}
