import Foundation

// MARK: - Result types

/// Every stress score runs from 0 to 100, where 50 is the user's own normal.
public enum StressLevel: String, CaseIterable, Sendable {
    case low
    case usual
    case raised
    case high

    public init(score: Double) {
        if score >= StressEngine.highThreshold {
            self = .high
        } else if score >= 65 {
            self = .raised
        } else if score >= 35 {
            self = .usual
        } else {
            self = .low
        }
    }
}

public enum StressSignal: String, CaseIterable, Sendable {
    case hrv
    case restingHR
    case sleep
    case respiratoryRate
    case skinTemperature

    /// Share of the night score. HRV leads because it is the most direct view
    /// of the autonomic nervous system. Skin temperature stays small: it also
    /// moves with illness, room temperature and the menstrual cycle.
    var weight: Double {
        switch self {
        case .hrv: return 0.40
        case .restingHR: return 0.25
        case .sleep: return 0.20
        case .respiratoryRate: return 0.10
        case .skinTemperature: return 0.05
        }
    }

    /// Smallest standard deviation used for the z-score, so that a very steady
    /// baseline does not turn noise into a large deviation.
    var minimumSD: Double {
        switch self {
        case .hrv: return 0.05 // ln(ms)
        case .restingHR: return 1
        case .sleep: return 5
        case .respiratoryRate: return 0.3
        case .skinTemperature: return 0.2
        }
    }

    /// +1 if a higher value points to more stress, -1 if a lower one does.
    var direction: Double {
        switch self {
        case .hrv, .sleep: return -1
        case .restingHR, .respiratoryRate, .skinTemperature: return 1
        }
    }
}

public struct StressComponent: Sendable {
    public let signal: StressSignal
    public let value: Double
    /// Personal average in the same unit as `value`.
    public let typical: Double
    public let score: Double
}

/// Overnight stress load, taken from the night that ended on this day.
public struct NightStress: Sendable {
    /// nil until HRV or resting HR has a reliable baseline.
    public let score: Double?
    public let components: [StressComponent]
    /// Earlier nights available for HRV or resting HR, whichever has more.
    public let nights: Int
}

public struct StressWindow: Sendable, Hashable {
    public let start: Date
    /// Median heart rate of the minutes at rest.
    public let bpm: Double
    public let score: Double

    public var end: Date { start.addingTimeInterval(StressEngine.windowSeconds) }
}

public struct StressEpisode: Sendable, Hashable {
    public let start: Date
    public let end: Date
    public let averageBpm: Double

    public var minutes: Double { end.timeIntervalSince(start) / 60 }
}

public enum DaytimeStressStatus: Sendable, Equatable {
    case ready
    /// Not enough earlier days yet.
    case calibrating(days: Int)
    /// Baseline exists, but this day has too little time at rest for a score.
    case tooLittleRest
    case noHeartRate
    /// Without steps, walking could not be told apart from stress.
    case noMovementData
}

public struct DaytimeStress: Sendable {
    public let status: DaytimeStressStatus
    public let score: Double?
    public let windows: [StressWindow]
    public let episodes: [StressEpisode]
    /// The user's usual daytime heart rate at rest.
    public let typicalBpm: Double?

    static func empty(_ status: DaytimeStressStatus) -> DaytimeStress {
        DaytimeStress(status: status, score: nil, windows: [], episodes: [], typicalBpm: nil)
    }

    public var highMinutes: Double {
        Double(windows.filter { $0.score >= StressEngine.highThreshold }.count) * StressEngine.windowSeconds / 60
    }
}

public struct StressDay: Sendable {
    public let dateKey: String
    public let night: NightStress
    public let daytime: DaytimeStress

    /// Mean of the night and daytime scores, or the one that is available.
    public var score: Double? {
        let parts = [night.score, daytime.score].compactMap { $0 }
        return parts.isEmpty ? nil : Stats.mean(parts)
    }
}

// MARK: - Engine

/// Estimates physiological stress from two sources, both judged against the
/// user's own history:
///
/// 1. **Night**: HRV, resting HR, sleep, respiration and skin temperature.
/// 2. **Daytime**: heart rate that is raised while the user is awake and not
///    moving. The Fitbit Air reports HRV during sleep only, so heart rate at
///    rest is the best daytime signal the API offers.
///
/// This measures arousal, not feelings. Caffeine, illness, heat, alcohol or
/// excitement raise it in the same way.
public enum StressEngine {
    public static let windowSeconds: TimeInterval = 15 * 60
    public static let highThreshold: Double = 85
    public static let minBaselineDays = 5

    /// z-score to 0-100, 50 = normal. Same slope as RecoveryEngine.
    static let slope = 1.1
    static let baselineNights = 30
    static let baselineDays = 14

    static let minSamplesPerWindow = 4
    /// 45 minutes in a row. Heart rate drifts up for shorter stretches all the
    /// time without any stress.
    static let minWindowsPerEpisode = 3
    /// Two hours at rest before a day gets a daytime score.
    static let minWindowsPerDay = 8

    static let slotsPerDay = 96
    static let slotReach = 6
    static let minWindowsPerSlot = 20

    /// From this many steps a minute counts as moving.
    static let movingSteps = 10
    /// Heart rate needs time to settle after moving, exercise and waking up.
    static let settleAfterMovingMinutes = 5
    static let settleAfterWorkoutMinutes = 60.0
    static let settleAfterSleepMinutes = 30.0
    /// Above this share of heart-rate reserve it is almost certainly exercise
    /// that was not logged, for example cycling, which produces no steps.
    static let exerciseReserveFraction = 0.5

    public static func score(z: Double) -> Double {
        100 * Stats.logistic(slope * z)
    }

    /// - Parameter sleepPerformance: percent per day key, only for days with sleep.
    public static func analyze(
        days: [String: DayRecord],
        sleepPerformance: [String: Double],
        maxHR: Double
    ) -> [String: StressDay] {
        let keys = days.keys.sorted()
        var restByDay: [String: [RestWindow]] = [:]
        for key in keys {
            guard let record = days[key], !record.hrSamples.isEmpty, record.stepMinutes != nil else { continue }
            restByDay[key] = restWindows(record: record, nextDay: days[DayKey.addDays(key, 1)], maxHR: maxHR)
        }

        var result: [String: StressDay] = [:]
        for (index, key) in keys.enumerated() {
            guard let record = days[key] else { continue }
            let earlierKeys = keys[..<index]
            let history = earlierKeys.compactMap { days[$0] }
            result[key] = StressDay(
                dateKey: key,
                night: night(today: record, history: history, sleepPerformance: sleepPerformance),
                daytime: daytime(
                    record: record,
                    rest: restByDay[key],
                    earlier: earlierKeys.compactMap { restByDay[$0] }
                )
            )
        }
        return result
    }

    // MARK: Night

    static func night(
        today: DayRecord,
        history: [DayRecord],
        sleepPerformance: [String: Double]
    ) -> NightStress {
        func value(_ signal: StressSignal, _ record: DayRecord) -> Double? {
            switch signal {
            case .hrv: return record.hrvRmssd.flatMap { $0 > 0 ? $0 : nil }
            case .restingHR: return record.restingHR
            case .sleep: return sleepPerformance[record.date]
            case .respiratoryRate: return record.respiratoryRate
            case .skinTemperature: return record.bodyTemp
            }
        }

        var components: [StressComponent] = []
        var nights = 0
        for signal in StressSignal.allCases {
            // HRV is right-skewed, so it is compared on a log scale.
            let isLog = signal == .hrv
            let past = history.compactMap { value(signal, $0) }
                .suffix(baselineNights)
                .map { isLog ? log($0) : $0 }
            if signal == .hrv || signal == .restingHR {
                nights = max(nights, past.count)
            }
            guard let current = value(signal, today),
                  past.count >= minBaselineDays,
                  let baseline = Stats.baseline(Array(past)) else { continue }
            let z = baseline.z(isLog ? log(current) : current, minSD: signal.minimumSD)
            components.append(StressComponent(
                signal: signal,
                value: current,
                typical: isLog ? exp(baseline.mean) : baseline.mean,
                score: score(z: z * signal.direction)
            ))
        }

        // Sleep, respiration and temperature support the score. On their own
        // they say too little about stress.
        guard components.contains(where: { $0.signal == .hrv || $0.signal == .restingHR }) else {
            return NightStress(score: nil, components: components, nights: nights)
        }
        let totalWeight = components.reduce(0) { $0 + $1.signal.weight }
        let weighted = components.reduce(0) { $0 + $1.score * $1.signal.weight }
        return NightStress(score: weighted / totalWeight, components: components, nights: nights)
    }

    // MARK: Daytime

    struct RestWindow {
        let start: Date
        /// Quarter hour of the day, 0-95.
        let slot: Int
        let bpm: Double
    }

    /// Splits the waking day into 15-minute windows and keeps the median heart
    /// rate of the minutes in which the user was at rest.
    static func restWindows(record: DayRecord, nextDay: DayRecord?, maxHR: Double) -> [RestWindow] {
        guard let dayStart = DayKey.date(from: record.date),
              let dayEnd = DayKey.date(from: DayKey.addDays(record.date, 1)) else { return [] }

        // Without recorded sleep the night cannot be cut out exactly, so only
        // hours in which most people are awake are used.
        var wakingStart = dayStart.addingTimeInterval(9 * 3600)
        var wakingEnd = dayStart.addingTimeInterval(22 * 3600)
        if let wake = record.mainSleep?.end {
            wakingStart = wake.addingTimeInterval(settleAfterSleepMinutes * 60)
        }
        if let bed = nextDay?.mainSleep?.start {
            wakingEnd = min(bed, dayEnd)
        }
        guard wakingStart < wakingEnd else { return [] }

        var excluded: [(start: Date, end: Date)] = []
        for nap in record.naps {
            excluded.append((nap.start, nap.end.addingTimeInterval(settleAfterSleepMinutes * 60)))
        }
        for workout in record.workouts {
            excluded.append((workout.start, workout.end.addingTimeInterval(settleAfterWorkoutMinutes * 60)))
        }

        var movingMinutes: Set<Int> = []
        for step in record.stepMinutes ?? [] where step.count >= movingSteps {
            let minute = minuteIndex(step.t)
            for offset in 0...settleAfterMovingMinutes {
                movingMinutes.insert(minute + offset)
            }
        }

        let restingHR = record.restingHR ?? 62
        let exerciseHR = restingHR + exerciseReserveFraction * max(0, maxHR - restingHR)

        var bins: [Int: [Double]] = [:]
        for sample in record.hrSamples {
            guard sample.t >= wakingStart, sample.t < wakingEnd,
                  sample.bpm < exerciseHR,
                  !movingMinutes.contains(minuteIndex(sample.t)),
                  !excluded.contains(where: { sample.t >= $0.start && sample.t < $0.end }) else { continue }
            bins[Int(sample.t.timeIntervalSince1970 / windowSeconds), default: []].append(sample.bpm)
        }
        return bins.keys.sorted().compactMap { bin in
            guard let values = bins[bin], values.count >= minSamplesPerWindow,
                  let median = Stats.percentile(values, 0.5) else { return nil }
            let start = Date(timeIntervalSince1970: Double(bin) * windowSeconds)
            let slot = Int(start.timeIntervalSince(dayStart) / windowSeconds)
            return RestWindow(start: start, slot: min(max(slot, 0), slotsPerDay - 1), bpm: median)
        }
    }

    static func daytime(record: DayRecord, rest: [RestWindow]?, earlier: [[RestWindow]]) -> DaytimeStress {
        guard !record.hrSamples.isEmpty else { return .empty(.noHeartRate) }
        guard let rest else { return .empty(.noMovementData) }

        let baselineDaysUsed = Array(earlier.filter { $0.count >= minWindowsPerDay }.suffix(baselineDays))
        guard baselineDaysUsed.count >= minBaselineDays else {
            return .empty(.calibrating(days: baselineDaysUsed.count))
        }

        // Medians and interquartile range, so single stressful days do not
        // shift what counts as normal.
        let pooled = baselineDaysUsed.flatMap { $0 }
        guard let typical = Stats.percentile(pooled.map { $0.bpm }, 0.5) else {
            return .empty(.calibrating(days: 0))
        }
        let typicalBySlot = typicalBpmBySlot(pooled, fallback: typical)
        func deviation(_ window: RestWindow) -> Double {
            window.bpm - typicalBySlot[window.slot]
        }

        let deviations = pooled.map { deviation($0) }
        let q1 = Stats.percentile(deviations, 0.25) ?? 0
        let q3 = Stats.percentile(deviations, 0.75) ?? 0
        let spread = max((q3 - q1) / 1.349, 3)

        let windows = rest.map {
            StressWindow(start: $0.start, bpm: $0.bpm, score: score(z: deviation($0) / spread))
        }

        // The day as a whole is compared with earlier days. Averaging the
        // window scores instead would pull every day towards 50. Means, not
        // medians, so that one long episode still raises the day. Earlier days
        // are cut at the same time of day, which keeps an unfinished day fair.
        var dayScore: Double?
        if rest.count >= minWindowsPerDay, let lastSlot = rest.map({ $0.slot }).max() {
            let earlierMeans = baselineDaysUsed.compactMap { day -> Double? in
                let sameHours = day.filter { $0.slot <= lastSlot }
                guard sameHours.count >= minWindowsPerDay else { return nil }
                return Stats.mean(sameHours.map { deviation($0) })
            }
            if earlierMeans.count >= minBaselineDays, let baseline = Stats.baseline(earlierMeans) {
                dayScore = score(z: baseline.z(Stats.mean(rest.map { deviation($0) }), minSD: 2))
            }
        }

        return DaytimeStress(
            status: dayScore == nil ? .tooLittleRest : .ready,
            score: dayScore,
            windows: windows,
            episodes: episodes(in: windows),
            typicalBpm: typical
        )
    }

    /// Usual heart rate for each quarter hour, taken from the 1.5 hours around
    /// it. Heart rate at rest follows a daily rhythm, which is not stress.
    static func typicalBpmBySlot(_ pooled: [RestWindow], fallback: Double) -> [Double] {
        (0..<slotsPerDay).map { slot in
            let near = pooled.filter { abs($0.slot - slot) <= slotReach }.map { $0.bpm }
            guard near.count >= minWindowsPerSlot else { return fallback }
            return Stats.percentile(near, 0.5) ?? fallback
        }
    }

    /// Runs of back-to-back windows at a high level.
    static func episodes(in windows: [StressWindow]) -> [StressEpisode] {
        var result: [StressEpisode] = []
        var run: [StressWindow] = []

        func close() {
            if run.count >= minWindowsPerEpisode, let first = run.first, let last = run.last {
                result.append(StressEpisode(
                    start: first.start,
                    end: last.end,
                    averageBpm: Stats.mean(run.map { $0.bpm })
                ))
            }
            run = []
        }

        for window in windows {
            guard window.score >= highThreshold else {
                close()
                continue
            }
            if let last = run.last, window.start > last.end {
                close()
            }
            run.append(window)
        }
        close()
        return result
    }

    private static func minuteIndex(_ date: Date) -> Int {
        Int(date.timeIntervalSince1970 / 60)
    }
}
