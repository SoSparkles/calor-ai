import Foundation
import SwiftUI

enum AppTheme {
    static let bg = Color(.systemBackground)
    static let sf = Color(.secondarySystemGroupedBackground)
    static let sf2 = Color(.tertiarySystemGroupedBackground)
    static let ln = Color(.separator)
    static let tx = Color.primary
    static let mt = Color.secondary
    static let ac = Color.accentColor
    static let acDark = Color(.systemBackground)
    static let wa = Color.orange
}

extension Color {
    init(hex: UInt, alpha: Double = 1.0) {
        self.init(
            .sRGB,
            red: Double((hex >> 16) & 0xFF) / 255.0,
            green: Double((hex >> 8) & 0xFF) / 255.0,
            blue: Double(hex & 0xFF) / 255.0,
            opacity: alpha
        )
    }
}

let MEALS = ["Colazione", "Pranzo", "Cena", "Spuntino"]
let SYNC_FILENAME = "calorai_sync.json"

let ACTIVITIES: [(Double, String)] = [
    (1.2, "Sedentaria"),
    (1.375, "Leggera (1–3 allenamenti/sett)"),
    (1.55, "Moderata (3–5 allenamenti)"),
    (1.725, "Alta (6–7 allenamenti)")
]

struct Cfg: Codable, Equatable {
    var key: String = ""
    var model: String = "llama-3.3-70b-versatile"
    var visionModel: String = "meta-llama/llama-4-scout-17b-16e-instruct"
    var url: String = "https://api.groq.com/openai/v1/chat/completions"
    var male: Bool = false
    var age: Int = 30
    var h: Int = 170
    var w: Double = 70.0
    var act: Double = 1.375
    var def: Int = 500
    var ghToken: String = ""
    var gistId: String = ""
    var profileUpdatedAt: Int64 = 0
}

struct Entry: Identifiable, Codable, Equatable {
    var id: Int64
    var name: String
    var kcal: Double
    var p: Double
    var c: Double
    var f: Double
    var meal: String
    var updatedAt: Int64

    init(id: Int64, name: String, kcal: Double, p: Double, c: Double, f: Double, meal: String = "Pranzo", updatedAt: Int64 = Int64(Date().timeIntervalSince1970 * 1000.0)) {
        self.id = id
        self.name = name
        self.kcal = kcal
        self.p = p
        self.c = c
        self.f = f
        self.meal = MEALS.contains(meal) ? meal : "Pranzo"
        self.updatedAt = updatedAt
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decode(Int64.self, forKey: .id)
        name = try container.decode(String.self, forKey: .name)
        kcal = try container.decode(Double.self, forKey: .kcal)
        p = try container.decode(Double.self, forKey: .p)
        c = try container.decode(Double.self, forKey: .c)
        f = try container.decode(Double.self, forKey: .f)
        let rawMeal = try container.decodeIfPresent(String.self, forKey: .meal) ?? "Pranzo"
        meal = MEALS.contains(rawMeal) ? rawMeal : "Pranzo"
        updatedAt = try container.decodeIfPresent(Int64.self, forKey: .updatedAt) ?? 0
    }
}

struct TargetInfo {
    let tdee: Double
    let t: Int
    let clamped: Bool
}

func nextEntryId(offset: Int = 0) -> Int64 {
    Int64(Date().timeIntervalSince1970 * 1000.0) * 1000 + Int64(offset % 1000)
}

func calcTarget(_ c: Cfg) -> TargetInfo {
    let bmr = 10.0 * c.w + 6.25 * Double(c.h) - 5.0 * Double(c.age) + (c.male ? 5.0 : -161.0)
    let tdee = bmr * c.act
    let floor = c.male ? 1500.0 : 1200.0
    let raw = tdee - Double(c.def)
    return TargetInfo(tdee: tdee, t: Int(max(raw, floor).rounded()), clamped: raw < floor)
}

func formatInt(_ val: Double) -> String {
    let fmt = NumberFormatter()
    fmt.locale = Locale(identifier: "it_IT")
    fmt.numberStyle = .decimal
    fmt.maximumFractionDigits = 0
    return fmt.string(from: NSNumber(value: val.rounded())) ?? "\(Int(val.rounded()))"
}

enum DateHelper {
    private static let formatter: DateFormatter = {
        let f = DateFormatter()
        f.dateFormat = "yyyy-MM-dd"
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = .current
        return f
    }()

    static func string(from date: Date = Date()) -> String {
        formatter.string(from: date)
    }

    static func date(from str: String) -> Date {
        formatter.date(from: str) ?? Date()
    }

    static func shift(_ str: String, days: Int) -> String {
        let d = date(from: str)
        let shifted = Calendar.current.date(byAdding: .day, value: days, to: d) ?? d
        return string(from: shifted)
    }

    static func displayLabel(for str: String) -> String {
        if str == string(from: Date()) { return "Oggi" }
        let d = date(from: str)
        let df = DateFormatter()
        df.locale = Locale(identifier: "it_IT")
        df.dateFormat = "EEE d MMM"
        let raw = df.string(from: d)
        return raw.prefix(1).uppercased() + raw.dropFirst()
    }
}

private struct SyncProfileDTO: Codable {
    var male: Bool
    var age: Int
    var h: Int
    var w: Double
    var act: Double
    var def: Int
}

private struct SyncPayloadDTO: Codable {
    var version: Int?
    var updatedAt: Int64?
    var profileUpdatedAt: Int64?
    var profile: SyncProfileDTO?
    var log: [String: [Entry]]?
    var weights: [String: Double]?
    var deletedIds: [Int64]?
}

struct SyncError: LocalizedError {
    let message: String
    var errorDescription: String? { message }
}

final class LocalStorage {
    private static let cfgKey = "calorai_cfg_v1"
    private static let logKey = "calorai_log_v1"
    private static let weightsKey = "calorai_weights_v1"
    private static let deletedKey = "calorai_deleted_v1"

    static func loadCfg() -> Cfg {
        guard let data = UserDefaults.standard.data(forKey: cfgKey),
              let decoded = try? JSONDecoder().decode(Cfg.self, from: data) else {
            var defaults = Cfg()
            defaults.key = KeychainService.load(account: "api_key")
            defaults.ghToken = KeychainService.load(account: "github_pat")
            return defaults
        }
        var cfg = decoded
        let secureKey = KeychainService.load(account: "api_key")
        let securePat = KeychainService.load(account: "github_pat")
        cfg.key = secureKey.isEmpty ? decoded.key : secureKey
        cfg.ghToken = securePat.isEmpty ? decoded.ghToken : securePat
        if !decoded.key.isEmpty || !decoded.ghToken.isEmpty {
            KeychainService.save(cfg.key, account: "api_key")
            KeychainService.save(cfg.ghToken, account: "github_pat")
            var clean = cfg
            clean.key = ""
            clean.ghToken = ""
            if let data = try? JSONEncoder().encode(clean) {
                UserDefaults.standard.set(data, forKey: cfgKey)
            }
        }
        return cfg
    }

    static func saveCfg(_ cfg: Cfg) {
        KeychainService.save(cfg.key, account: "api_key")
        KeychainService.save(cfg.ghToken, account: "github_pat")
        var stored = cfg
        stored.key = ""
        stored.ghToken = ""
        if let data = try? JSONEncoder().encode(stored) {
            UserDefaults.standard.set(data, forKey: cfgKey)
        }
    }

    static func loadLog() -> [String: [Entry]] {
        guard let data = UserDefaults.standard.data(forKey: logKey),
              let decoded = try? JSONDecoder().decode([String: [Entry]].self, from: data) else {
            return [:]
        }
        return decoded
    }

    static func saveLog(_ log: [String: [Entry]]) {
        let clean = log.filter { !$0.value.isEmpty }
        if let data = try? JSONEncoder().encode(clean) {
            UserDefaults.standard.set(data, forKey: logKey)
        }
    }

    static func loadWeights() -> [String: Double] {
        guard let data = UserDefaults.standard.data(forKey: weightsKey),
              let decoded = try? JSONDecoder().decode([String: Double].self, from: data) else {
            return [:]
        }
        return decoded
    }

    static func saveWeights(_ weights: [String: Double]) {
        if let data = try? JSONEncoder().encode(weights) {
            UserDefaults.standard.set(data, forKey: weightsKey)
        }
    }

    static func loadDeleted() -> Set<Int64> {
        guard let data = UserDefaults.standard.data(forKey: deletedKey),
              let decoded = try? JSONDecoder().decode([Int64].self, from: data) else {
            return []
        }
        return Set(decoded)
    }

    static func saveDeleted(_ ids: Set<Int64>) {
        let trimmed = Array(ids).suffix(500)
        if let data = try? JSONEncoder().encode(Array(trimmed)) {
            UserDefaults.standard.set(data, forKey: deletedKey)
        }
    }
}

enum GistSyncService {
    static func sync(
        cfg: Cfg,
        localLog: [String: [Entry]],
        localWeights: [String: Double],
        localDeleted: Set<Int64>
    ) async throws -> (Cfg, [String: [Entry]], [String: Double], Set<Int64>, String) {
        let token = cfg.ghToken.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !token.isEmpty else { throw SyncError(message: "Token GitHub mancante") }

        var activeGistId = cfg.gistId.trimmingCharacters(in: .whitespacesAndNewlines)
        var remoteContent: String?

        if !activeGistId.isEmpty {
            let (code, data) = try await githubRequest(url: "https://api.github.com/gists/\(activeGistId)", method: "GET", token: token)
            if code == 200 {
                remoteContent = extractSyncContent(from: data)
            } else if code == 404 {
                activeGistId = ""
            } else {
                throw SyncError(message: "Errore Gist (\(code))")
            }
        }

        if activeGistId.isEmpty {
            let (listCode, listData) = try await githubRequest(url: "https://api.github.com/gists?per_page=50", method: "GET", token: token)
            guard (200...299).contains(listCode) else {
                throw SyncError(message: "Token GitHub non valido (\(listCode))")
            }
            if let arr = try? JSONSerialization.jsonObject(with: listData) as? [[String: Any]] {
                for g in arr {
                    if let files = g["files"] as? [String: Any], files[SYNC_FILENAME] != nil,
                       let foundId = g["id"] as? String {
                        activeGistId = foundId
                        let (gCode, gData) = try await githubRequest(url: "https://api.github.com/gists/\(foundId)", method: "GET", token: token)
                        if gCode == 200 {
                            remoteContent = extractSyncContent(from: gData)
                        }
                        break
                    }
                }
            }
        }

        if activeGistId.isEmpty {
            let payloadStr = try encodePayload(cfg: cfg, log: localLog, weights: localWeights, deleted: localDeleted)
            let bodyObj: [String: Any] = [
                "description": "CalorAI Sync Data",
                "public": false,
                "files": [SYNC_FILENAME: ["content": payloadStr]]
            ]
            let bodyData = try JSONSerialization.data(withJSONObject: bodyObj)
            let (createCode, createData) = try await githubRequest(url: "https://api.github.com/gists", method: "POST", token: token, body: bodyData)
            guard (200...299).contains(createCode),
                  let json = try? JSONSerialization.jsonObject(with: createData) as? [String: Any],
                  let newId = json["id"] as? String else {
                throw SyncError(message: "Creazione Gist fallita (\(createCode))")
            }
            var updatedCfg = cfg
            updatedCfg.gistId = newId
            return (updatedCfg, localLog, localWeights, localDeleted, "Gist creato & sincronizzato")
        }

        var mergedCfg = cfg
        mergedCfg.gistId = activeGistId
        var mergedDeleted = localDeleted
        var remoteLog: [String: [Entry]] = [:]
        var remoteWeights: [String: Double] = [:]

        if let content = remoteContent, let cData = content.data(using: .utf8),
           let rDto = try? JSONDecoder().decode(SyncPayloadDTO.self, from: cData) {
            if let rDel = rDto.deletedIds {
                mergedDeleted.formUnion(rDel)
            }
            if let rProf = rDto.profile, (rDto.profileUpdatedAt ?? 0) > mergedCfg.profileUpdatedAt {
                mergedCfg.male = rProf.male
                mergedCfg.age = rProf.age
                mergedCfg.h = rProf.h
                mergedCfg.w = rProf.w
                mergedCfg.act = rProf.act
                mergedCfg.def = rProf.def
                mergedCfg.profileUpdatedAt = rDto.profileUpdatedAt ?? mergedCfg.profileUpdatedAt
            }
            remoteLog = rDto.log ?? [:]
            remoteWeights = rDto.weights ?? [:]
        }

        let allDays = Set(localLog.keys).union(remoteLog.keys)
        var mergedLog: [String: [Entry]] = [:]
        for day in allDays {
            var orderedIds: [Int64] = []
            var byId: [Int64: Entry] = [:]
            for item in (remoteLog[day] ?? []) where !mergedDeleted.contains(item.id) {
                if byId[item.id] == nil { orderedIds.append(item.id) }
                byId[item.id] = item
            }
            for item in (localLog[day] ?? []) where !mergedDeleted.contains(item.id) {
                if byId[item.id] == nil { orderedIds.append(item.id) }
                if let existing = byId[item.id], item.updatedAt < existing.updatedAt {
                    continue
                }
                byId[item.id] = item
            }
            let dayList = orderedIds.compactMap { byId[$0] }
            if !dayList.isEmpty {
                mergedLog[day] = dayList
            }
        }

        var mergedWeights = remoteWeights
        for (k, v) in localWeights {
            mergedWeights[k] = v
        }

        let trimmedDeleted = Set(Array(mergedDeleted).suffix(500))
        let finalPayload = try encodePayload(cfg: mergedCfg, log: mergedLog, weights: mergedWeights, deleted: trimmedDeleted)
        let patchObj: [String: Any] = [
            "files": [SYNC_FILENAME: ["content": finalPayload]]
        ]
        let patchData = try JSONSerialization.data(withJSONObject: patchObj)
        let (patchCode, _) = try await githubRequest(url: "https://api.github.com/gists/\(activeGistId)", method: "PATCH", token: token, body: patchData)
        guard (200...299).contains(patchCode) else {
            throw SyncError(message: "Aggiornamento Gist fallito (\(patchCode))")
        }

        let tf = DateFormatter()
        tf.dateFormat = "HH:mm"
        return (mergedCfg, mergedLog, mergedWeights, trimmedDeleted, "Sincronizzato alle \(tf.string(from: Date()))")
    }

    private static func githubRequest(url: String, method: String, token: String, body: Data? = nil) async throws -> (Int, Data) {
        guard let reqUrl = URL(string: url) else { throw SyncError(message: "URL non valido") }
        var req = URLRequest(url: reqUrl)
        req.httpMethod = method
        req.timeoutInterval = 30
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        req.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
        req.setValue("2022-11-28", forHTTPHeaderField: "X-GitHub-Api-Version")
        if let body = body {
            req.httpBody = body
            req.setValue("application/json; charset=utf-8", forHTTPHeaderField: "Content-Type")
        }
        let (data, response) = try await URLSession.shared.data(for: req)
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        return (code, data)
    }

    private static func extractSyncContent(from data: Data) -> String? {
        guard let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let files = root["files"] as? [String: Any],
              let target = files[SYNC_FILENAME] as? [String: Any] else {
            return nil
        }
        return target["content"] as? String
    }

    private static func encodePayload(cfg: Cfg, log: [String: [Entry]], weights: [String: Double], deleted: Set<Int64>) throws -> String {
        let dto = SyncPayloadDTO(
            version: 2,
            updatedAt: Int64(Date().timeIntervalSince1970 * 1000.0),
            profileUpdatedAt: cfg.profileUpdatedAt,
            profile: SyncProfileDTO(male: cfg.male, age: cfg.age, h: cfg.h, w: cfg.w, act: cfg.act, def: cfg.def),
            log: log.filter { !$0.value.isEmpty },
            weights: weights,
            deletedIds: Array(deleted).suffix(500).map { $0 }
        )
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        let data = try encoder.encode(dto)
        return String(data: data, encoding: .utf8) ?? "{}"
    }
}