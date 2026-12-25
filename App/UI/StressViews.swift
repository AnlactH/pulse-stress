import Charts
import SwiftUI

// MARK: - Labels and colors

extension Theme {
    static func stressColor(_ level: StressLevel) -> Color {
        switch level {
        case .low: return teal
        case .usual: return green
        case .raised: return yellow
        case .high: return red
        }
    }
}

private func stressLevelLabel(_ level: StressLevel, _ lang: PulseLanguage) -> String {
    switch (level, lang) {
    case (.low, .de): return "Niedrig"
    case (.low, .en): return "Low"
    case (.usual, .de): return "Normal für dich"
    case (.usual, .en): return "Usual for you"
    case (.raised, .de): return "Erhöht"
    case (.raised, .en): return "Raised"
    case (.high, .de): return "Hoch"
    case (.high, .en): return "High"
    }
}

private func stressSignalLabel(_ signal: StressSignal, _ lang: PulseLanguage) -> String {
    switch signal {
    case .hrv: return HealthMetricKind.hrv.label(lang)
    case .restingHR: return HealthMetricKind.restingHR.label(lang)
    case .sleep: return lang == .de ? "Schlaf" : "Sleep"
    case .respiratoryRate: return HealthMetricKind.respiratoryRate.label(lang)
    case .skinTemperature: return HealthMetricKind.bodyTemp.label(lang)
    }
}

private func stressSignalDetail(_ component: StressComponent, _ lang: PulseLanguage) -> String {
    let format: String
    let unit: String
    switch component.signal {
    case .hrv: (format, unit) = ("%.0f", "ms")
    case .restingHR: (format, unit) = ("%.0f", HealthMetricKind.restingHR.unit(lang))
    case .sleep: (format, unit) = ("%.0f", "%")
    case .respiratoryRate: (format, unit) = ("%.1f", "/min")
    case .skinTemperature: (format, unit) = ("%.1f", "°C")
    }
    let value = String(format: format, component.value)
    let typical = String(format: format, component.typical)
    return lang == .de ? "\(value) \(unit) · sonst \(typical)" : "\(value) \(unit) · usually \(typical)"
}

private func checkInLabel(_ level: Int, _ lang: PulseLanguage) -> String {
    let labels = lang == .de
        ? ["Ruhig", "Entspannt", "Mittel", "Gestresst", "Sehr gestresst"]
        : ["Calm", "Relaxed", "Medium", "Stressed", "Very stressed"]
    return labels[min(max(level, 1), 5) - 1]
}

private func checkInColor(_ level: Int) -> Color {
    switch level {
    case ...2: return Theme.teal
    case 3: return Theme.yellow
    default: return Theme.red
    }
}

// MARK: - Today card

struct StressCard: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        SectionCard("Stress") {
            VStack(alignment: .leading, spacing: 14) {
                NavigationLink {
                    StressDetailView()
                } label: {
                    summary.contentShape(Rectangle())
                }
                .buttonStyle(.plain)

                if model.selectedDayKey == DayKey.today() {
                    StressCheckInRow()
                }
            }
        }
    }

    @ViewBuilder
    private var summary: some View {
        if let day = model.stress(for: model.selectedDayKey), let score = day.score {
            let level = StressLevel(score: score)
            HStack(spacing: 18) {
                RingGauge(progress: score / 100, color: Theme.stressColor(level), lineWidth: 10) {
                    Text("\(Int(score.rounded()))")
                        .font(.system(size: 28, weight: .bold, design: .rounded))
                        .foregroundStyle(Theme.textPrimary)
                }
                .frame(width: 92, height: 92)

                VStack(alignment: .leading, spacing: 6) {
                    Text(stressLevelLabel(level, model.language))
                        .font(.system(.title3, design: .rounded).weight(.bold))
                        .foregroundStyle(Theme.stressColor(level))
                    partRow(model.loc("Nacht", "Night"), day.night.score)
                    partRow(model.loc("Tag in Ruhe", "Daytime at rest"), day.daytime.score)
                    if day.daytime.highMinutes > 0 {
                        Text(model.loc("\(Int(day.daytime.highMinutes)) min hoch", "\(Int(day.daytime.highMinutes)) min high"))
                            .font(.caption)
                            .foregroundStyle(Theme.textSecondary)
                    }
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right")
                    .font(.caption)
                    .foregroundStyle(Theme.textSecondary)
            }
        } else {
            EmptyDataHint(text: model.loc(
                "Noch kein Stresswert. Er braucht mindestens \(StressEngine.minBaselineDays) frühere Tage mit Daten.",
                "No stress score yet. It needs at least \(StressEngine.minBaselineDays) earlier days with data."
            ))
        }
    }

    private func partRow(_ label: String, _ score: Double?) -> some View {
        HStack {
            Text(label)
                .foregroundStyle(Theme.textSecondary)
            Spacer()
            Text(score.map { "\(Int($0.rounded()))" } ?? "–")
                .monospacedDigit()
                .foregroundStyle(Theme.textPrimary)
        }
        .font(.caption)
    }
}

// MARK: - Check-in

struct StressCheckInRow: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(model.loc("Wie gestresst fühlst du dich gerade?", "How stressed do you feel right now?"))
                .font(.caption)
                .foregroundStyle(Theme.textSecondary)
            HStack(spacing: 8) {
                ForEach(1...5, id: \.self) { level in
                    Button {
                        model.addStressCheckIn(level: level)
                    } label: {
                        Text("\(level)")
                            .font(.system(.headline, design: .rounded))
                            .frame(maxWidth: .infinity, minHeight: 44)
                            .background(
                                RoundedRectangle(cornerRadius: 10, style: .continuous)
                                    .fill(checkInColor(level).opacity(0.16))
                            )
                            .foregroundStyle(checkInColor(level))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("\(level), \(checkInLabel(level, model.language))")
                }
            }
            HStack {
                Text(checkInLabel(1, model.language))
                Spacer()
                Text(checkInLabel(5, model.language))
            }
            .font(.caption2)
            .foregroundStyle(Theme.textSecondary)

            if let last = model.checkIns(on: DayKey.today()).last {
                Text(model.loc(
                    "Zuletzt: \(checkInLabel(last.level, .de)), \(Fmt.clock(last.time))",
                    "Last: \(checkInLabel(last.level, .en)), \(Fmt.clock(last.time))"
                ))
                .font(.caption2)
                .foregroundStyle(Theme.textSecondary)
            }
        }
    }
}

// MARK: - Timeline

struct StressTimelineChart: View {
    let windows: [StressWindow]
    let checkIns: [StressCheckIn]
    let language: PulseLanguage

    var body: some View {
        Chart {
            ForEach(windows, id: \.start) { window in
                RectangleMark(
                    xStart: .value("Start", window.start),
                    xEnd: .value("End", window.end),
                    yStart: .value("Zero", 0),
                    yEnd: .value("Stress", window.score)
                )
                .foregroundStyle(Theme.stressColor(StressLevel(score: window.score)).opacity(0.85))
            }
            RuleMark(y: .value("Usual", 50))
                .foregroundStyle(Theme.textSecondary.opacity(0.7))
                .lineStyle(StrokeStyle(lineWidth: 1, dash: [3, 4]))
            ForEach(checkIns) { checkIn in
                PointMark(
                    x: .value("Time", checkIn.time),
                    y: .value("Felt", Double(checkIn.level - 1) * 25)
                )
                .foregroundStyle(Color.white)
                .symbolSize(60)
            }
        }
        .chartYScale(domain: 0...100)
        .chartXAxis {
            AxisMarks(values: .stride(by: .hour, count: 3)) { _ in
                AxisGridLine().foregroundStyle(Theme.stroke)
                AxisValueLabel(format: .dateTime.hour())
                    .foregroundStyle(Theme.textSecondary)
            }
        }
        .chartYAxis { defaultYAxis() }
        .frame(height: 170)
        .accessibilityLabel(language == .de ? "Stressverlauf des Tages" : "Stress over the day")
    }
}

// MARK: - Detail

struct StressDetailView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        ZStack {
            Theme.bg.ignoresSafeArea()
            ScrollView {
                VStack(spacing: 14) {
                    if let day = model.stress(for: model.selectedDayKey) {
                        heroCard(day)
                        timelineCard(day.daytime)
                        nightCard(day.night)
                    } else {
                        EmptyDataHint(text: model.loc("Keine Daten für diesen Tag.", "No data for this day."))
                    }
                    checkInCard
                    trendCard
                    explanationCard
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 24)
            }
        }
        .navigationTitle("Stress")
        .navigationBarTitleDisplayMode(.inline)
    }

    @ViewBuilder
    private func heroCard(_ day: StressDay) -> some View {
        SectionCard {
            if let score = day.score {
                let level = StressLevel(score: score)
                VStack(spacing: 12) {
                    RingGauge(progress: score / 100, color: Theme.stressColor(level), lineWidth: 18) {
                        VStack(spacing: 2) {
                            Text("\(Int(score.rounded()))")
                                .font(.system(size: 52, weight: .bold, design: .rounded))
                                .foregroundStyle(Theme.textPrimary)
                            Text(model.loc("50 = normal", "50 = usual"))
                                .font(.subheadline)
                                .foregroundStyle(Theme.textSecondary)
                        }
                    }
                    .frame(width: 190, height: 190)
                    PillBadge(text: stressLevelLabel(level, model.language), color: Theme.stressColor(level))
                    if day.night.score == nil || day.daytime.score == nil {
                        Text(day.night.score == nil
                            ? model.loc("Nur aus dem Tag berechnet.", "Based on daytime only.")
                            : model.loc("Nur aus der Nacht berechnet.", "Based on the night only."))
                            .font(.caption)
                            .foregroundStyle(Theme.textSecondary)
                    }
                }
                .frame(maxWidth: .infinity)
            } else {
                EmptyDataHint(text: model.loc("Noch kein Stresswert für diesen Tag.", "No stress score for this day yet."))
            }
        }
    }

    private func timelineCard(_ daytime: DaytimeStress) -> some View {
        SectionCard(model.loc("Tagesverlauf", "Daytime")) {
            VStack(alignment: .leading, spacing: 12) {
                if let hint = statusHint(daytime.status) {
                    Text(hint)
                        .font(.caption)
                        .foregroundStyle(Theme.textSecondary)
                }
                if !daytime.windows.isEmpty {
                    StressTimelineChart(
                        windows: daytime.windows,
                        checkIns: model.checkIns(on: model.selectedDayKey),
                        language: model.language
                    )
                    Text(model.loc(
                        "Puls in Ruhe, in 15-Minuten-Schritten. Lücken sind Bewegung, Training, Schlaf oder fehlende Daten. Weiße Punkte sind deine Check-ins.",
                        "Heart rate at rest in 15-minute steps. Gaps are movement, exercise, sleep or missing data. White dots are your check-ins."
                    ))
                    .font(.caption2)
                    .foregroundStyle(Theme.textSecondary)
                }
                if let typical = daytime.typicalBpm {
                    Text(model.loc(
                        "Dein üblicher Ruhepuls am Tag: \(Int(typical.rounded())) S/min",
                        "Your usual daytime heart rate at rest: \(Int(typical.rounded())) bpm"
                    ))
                    .font(.caption)
                    .foregroundStyle(Theme.textPrimary)
                }
                ForEach(daytime.episodes, id: \.start) { episode in
                    HStack {
                        Image(systemName: "bolt.heart")
                            .foregroundStyle(Theme.red)
                        Text("\(Fmt.clock(episode.start)) – \(Fmt.clock(episode.end))")
                            .foregroundStyle(Theme.textPrimary)
                        Spacer()
                        Text("Ø \(Int(episode.averageBpm.rounded())) \(HealthMetricKind.restingHR.unit(model.language))")
                            .foregroundStyle(Theme.textSecondary)
                    }
                    .font(.caption.monospacedDigit())
                }
            }
        }
    }

    private func statusHint(_ status: DaytimeStressStatus) -> String? {
        switch status {
        case .ready:
            return nil
        case .calibrating(let days):
            return model.loc(
                "Lernt noch dein Normal: \(days) von \(StressEngine.minBaselineDays) Tagen.",
                "Still learning your normal: \(days) of \(StressEngine.minBaselineDays) days."
            )
        case .tooLittleRest:
            return model.loc(
                "Noch zu wenig Ruhezeit für einen Tageswert (mindestens 2 Stunden).",
                "Not enough time at rest for a daytime score yet (at least 2 hours)."
            )
        case .noHeartRate:
            return model.loc("Keine Herzfrequenz für diesen Tag geladen.", "No heart rate loaded for this day.")
        case .noMovementData:
            return model.loc(
                "Keine Schritte für diesen Tag. Ohne sie lässt sich Gehen nicht von Stress unterscheiden.",
                "No steps for this day. Without them, walking can't be told apart from stress."
            )
        }
    }

    private func nightCard(_ night: NightStress) -> some View {
        SectionCard(model.loc("Letzte Nacht", "Last night")) {
            VStack(alignment: .leading, spacing: 12) {
                if night.score == nil {
                    Text(night.nights < StressEngine.minBaselineDays
                        ? model.loc(
                            "Lernt noch dein Normal: \(night.nights) von \(StressEngine.minBaselineDays) Nächten.",
                            "Still learning your normal: \(night.nights) of \(StressEngine.minBaselineDays) nights."
                        )
                        : model.loc(
                            "Keine HRV und kein Ruhepuls für diese Nacht.",
                            "No HRV or resting heart rate for this night."
                        ))
                        .font(.caption)
                        .foregroundStyle(Theme.textSecondary)
                }
                ForEach(night.components, id: \.signal) { component in
                    HStack {
                        Circle()
                            .fill(Theme.stressColor(StressLevel(score: component.score)))
                            .frame(width: 8, height: 8)
                        Text(stressSignalLabel(component.signal, model.language))
                            .foregroundStyle(Theme.textPrimary)
                        Spacer()
                        Text(stressSignalDetail(component, model.language))
                            .monospacedDigit()
                            .foregroundStyle(Theme.textSecondary)
                    }
                    .font(.caption)
                }
            }
        }
    }

    private var checkInCard: some View {
        SectionCard("Check-ins") {
            VStack(alignment: .leading, spacing: 14) {
                if model.selectedDayKey == DayKey.today() {
                    StressCheckInRow()
                }
                ForEach(model.checkIns(on: model.selectedDayKey)) { checkIn in
                    HStack(spacing: 10) {
                        Text(Fmt.clock(checkIn.time))
                            .monospacedDigit()
                            .foregroundStyle(Theme.textSecondary)
                        Text(checkInLabel(checkIn.level, model.language))
                            .foregroundStyle(checkInColor(checkIn.level))
                        Spacer()
                        if let measured = checkIn.measuredScore {
                            Text(model.loc("gemessen \(Int(measured.rounded()))", "measured \(Int(measured.rounded()))"))
                                .foregroundStyle(Theme.textSecondary)
                        }
                        Button {
                            model.removeStressCheckIn(id: checkIn.id)
                        } label: {
                            Image(systemName: "trash")
                                .foregroundStyle(Theme.textSecondary)
                                .frame(width: 32, height: 32)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(model.loc("Check-in löschen", "Delete check-in"))
                    }
                    .font(.caption)
                }
                agreementText
                    .font(.caption)
                    .foregroundStyle(Theme.textSecondary)
            }
        }
    }

    private var agreementText: Text {
        guard let agreement = model.stressAgreement else {
            let minimum = StressCheckInEngine.minPerGroup
            return Text(model.loc(
                "Ab je \(minimum) ruhigen und gestressten Check-ins mit Messwert siehst du hier, ob der Wert zu deinem Gefühl passt.",
                "After \(minimum) calm and \(minimum) stressed check-ins with a measurement, this shows whether the score matches how you feel."
            ))
        }
        let stressed = Int(agreement.whenStressed.rounded())
        let calm = Int(agreement.whenCalm.rounded())
        let numbers = model.loc(
            "Gemessen im Schnitt \(stressed), wenn du gestresst warst, und \(calm), wenn du ruhig warst. ",
            "Measured \(stressed) on average when you felt stressed and \(calm) when you felt calm. "
        )
        let verdict = agreement.matches
            ? model.loc("Der Wert passt zu deinem Gefühl.", "The score matches how you feel.")
            : model.loc("Der Wert passt bisher nicht klar zu deinem Gefühl.", "So far the score doesn't clearly match how you feel.")
        return Text(numbers + verdict)
    }

    private var trendCard: some View {
        SectionCard(model.loc("Letzte 30 Tage", "Last 30 days")) {
            let points = trendPoints(model.trend(30) { model.stress(for: $0.date)?.score })
            if points.count >= 2 {
                Chart {
                    ForEach(points) { point in
                        BarMark(
                            x: .value("Day", point.date, unit: .day),
                            y: .value("Stress", point.value)
                        )
                        .foregroundStyle(Theme.stressColor(StressLevel(score: point.value)))
                        .cornerRadius(3)
                    }
                    RuleMark(y: .value("Usual", 50))
                        .foregroundStyle(Theme.textSecondary.opacity(0.7))
                        .lineStyle(StrokeStyle(lineWidth: 1, dash: [3, 4]))
                }
                .chartYScale(domain: 0...100)
                .chartXAxis { defaultXAxis() }
                .chartYAxis { defaultYAxis() }
                .frame(height: 150)
            } else {
                EmptyDataHint(text: model.loc("Noch zu wenige Tage.", "Not enough days yet."))
            }
        }
    }

    private var explanationCard: some View {
        SectionCard(model.loc("Was das bedeutet", "What this means")) {
            Text(model.loc(
                "Der Wert vergleicht dich nur mit dir selbst: 50 ist dein Normal, ab \(Int(StressEngine.highThreshold)) ist hoch. Er misst körperliche Anspannung, keine Gefühle. Koffein, Krankheit, Hitze, Alkohol oder Vorfreude erhöhen ihn genauso. Kein Medizinprodukt.",
                "The score compares you only with yourself: 50 is your normal, \(Int(StressEngine.highThreshold)) and up is high. It measures physical arousal, not feelings. Caffeine, illness, heat, alcohol or excitement raise it too. Not a medical device."
            ))
            .font(.caption)
            .foregroundStyle(Theme.textSecondary)
        }
    }
}
