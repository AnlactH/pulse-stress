import Foundation

// MARK: - Check-ins

/// How stressed the user felt at one moment, from 1 (calm) to 5 (very stressed).
public struct StressCheckIn: Codable, Hashable, Sendable, Identifiable {
    public var id: UUID
    public var time: Date
    public var level: Int
    /// Measured score around `time`. It is stored with the check-in because the
    /// heart rate behind it is deleted after 28 days.
    public var measuredScore: Double?

    public init(id: UUID = UUID(), time: Date = Date(), level: Int, measuredScore: Double? = nil) {
        self.id = id
        self.time = time
        self.level = min(max(level, 1), 5)
        self.measuredScore = measuredScore
    }
}

/// Stores check-ins in their own file, so a sync never touches them.
public final class StressCheckInStore {
    public private(set) var checkIns: [StressCheckIn] = []
    public let fileURL: URL

    public init(directory: URL, filename: String = "stress-checkins.json") {
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        self.fileURL = directory.appendingPathComponent(filename)
        load()
    }

    public func load() {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        guard let data = try? Data(contentsOf: fileURL),
              let decoded = try? decoder.decode([StressCheckIn].self, from: data) else { return }
        checkIns = decoded
    }

    @discardableResult
    public func save() -> Bool {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        guard let data = try? encoder.encode(checkIns) else { return false }
        return (try? data.write(to: fileURL, options: .atomic)) != nil
    }

    public func add(_ checkIn: StressCheckIn) {
        checkIns.append(checkIn)
        checkIns.sort { $0.time < $1.time }
    }

    public func remove(id: UUID) {
        checkIns.removeAll { $0.id == id }
    }

    /// Copies the measured score to every check-in that has heart rate around
    /// it. Returns true if anything changed.
    public func attachScores(from days: [String: StressDay]) -> Bool {
        var changed = false
        for index in checkIns.indices {
            guard let score = StressCheckInEngine.measuredScore(at: checkIns[index].time, days: days),
                  score != checkIns[index].measuredScore else { continue }
            checkIns[index].measuredScore = score
            changed = true
        }
        return changed
    }

    public func wipe() {
        checkIns = []
        try? FileManager.default.removeItem(at: fileURL)
    }
}

// MARK: - Felt versus measured

public struct StressAgreement: Sendable {
    /// Average measured score when the user felt stressed (4-5).
    public let whenStressed: Double
    /// Average measured score when the user felt calm (1-2).
    public let whenCalm: Double
    public let stressedCount: Int
    public let calmCount: Int
    /// True if the difference exceeds twice its standard error and points the
    /// expected way.
    public let matches: Bool
}

public enum StressCheckInEngine {
    /// Same minimum per group as JournalEngine.
    public static let minPerGroup = 5
    /// People rate how the last while felt, so the window looks mostly back.
    static let lookBack: TimeInterval = 45 * 60
    static let lookAhead: TimeInterval = 15 * 60

    public static func measuredScore(at time: Date, days: [String: StressDay]) -> Double? {
        guard let day = days[DayKey.string(from: time)] else { return nil }
        let from = time.addingTimeInterval(-lookBack)
        let to = time.addingTimeInterval(lookAhead)
        let scores = day.daytime.windows
            .filter { $0.end > from && $0.start < to }
            .map { $0.score }
        return scores.isEmpty ? nil : Stats.mean(scores)
    }

    public static func agreement(_ checkIns: [StressCheckIn]) -> StressAgreement? {
        let stressed = checkIns.filter { $0.level >= 4 }.compactMap { $0.measuredScore }
        let calm = checkIns.filter { $0.level <= 2 }.compactMap { $0.measuredScore }
        guard stressed.count >= minPerGroup, calm.count >= minPerGroup else { return nil }

        let delta = Stats.mean(stressed) - Stats.mean(calm)
        let varStressed = pow(Stats.standardDeviation(stressed), 2) / Double(stressed.count)
        let varCalm = pow(Stats.standardDeviation(calm), 2) / Double(calm.count)
        let standardError = sqrt(varStressed + varCalm)
        return StressAgreement(
            whenStressed: Stats.mean(stressed),
            whenCalm: Stats.mean(calm),
            stressedCount: stressed.count,
            calmCount: calm.count,
            matches: delta > 2 * max(standardError, 0.001)
        )
    }
}
