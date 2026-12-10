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
    var macroTargets: MacroTargets = MacroTargets()
    var macroTargetsUpdatedAt: Int64 = 0

    private enum CodingKeys: String, CodingKey {
        case key, model, visionModel, url, male, age, h, w, act, def
        case ghToken, gistId, profileUpdatedAt, macroTargets, macroTargetsUpdatedAt
    }

}

struct MacroTargets: Codable, Equatable {
    var p: Double = 120
    var c: Double = 250
    var f: Double = 70
}

extension Cfg {
    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        key = try values.decodeIfPresent(String.self, forKey: .key) ?? ""
        model = try values.decodeIfPresent(String.self, forKey: .model) ?? "llama-3.3-70b-versatile"
        visionModel = try values.decodeIfPresent(String.self, forKey: .visionModel) ?? "meta-llama/llama-4-scout-17b-16e-instruct"
        url = try values.decodeIfPresent(String.self, forKey: .url) ?? "https://api.groq.com/openai/v1/chat/completions"
        male = try values.decodeIfPresent(Bool.self, forKey: .male) ?? false
        age = try values.decodeIfPresent(Int.self, forKey: .age) ?? 30
        h = try values.decodeIfPresent(Int.self, forKey: .h) ?? 170
        w = try values.decodeIfPresent(Double.self, forKey: .w) ?? 70.0
        act = try values.decodeIfPresent(Double.self, forKey: .act) ?? 1.375
        def = try values.decodeIfPresent(Int.self, forKey: .def) ?? 500
        ghToken = try values.decodeIfPresent(String.self, forKey: .ghToken) ?? ""
        gistId = try values.decodeIfPresent(String.self, forKey: .gistId) ?? ""
        profileUpdatedAt = try values.decodeIfPresent(Int64.self, forKey: .profileUpdatedAt) ?? 0
        macroTargets = try values.decodeIfPresent(MacroTargets.self, forKey: .macroTargets) ?? MacroTargets()
        macroTargetsUpdatedAt = try values.decodeIfPresent(Int64.self, forKey: .macroTargetsUpdatedAt) ?? 0
    }
}

struct Entry: Identifiable, Codable, Equatable {
    var id: Int64
    var name: String
    var kcal: Double
    var p: Double
    var c: Double
    var f: Double
    var fiber: Double
    var meal: String
    var updatedAt: Int64

    init(id: Int64, name: String, kcal: Double, p: Double, c: Double, f: Double, meal: String = "Pranzo", updatedAt: Int64 = Int64(Date().timeIntervalSince1970 * 1000.0), fiber: Double = 0) {
        self.id = id
        self.name = name
        self.kcal = kcal
        self.p = p
        self.c = c
        self.f = f
        self.fiber = fiber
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
        fiber = try container.decodeIfPresent(Double.self, forKey: .fiber) ?? 0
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

struct WeightRecord: Codable, Equatable {
    var value: Double
    var updatedAt: Int64

    init(value: Double, updatedAt: Int64 = Int64(Date().timeIntervalSince1970 * 1000.0)) {
        self.value = value
        self.updatedAt = updatedAt
    }

    init(from decoder: Decoder) throws {
        if let single = try? decoder.singleValueContainer(),
           let legacyValue = try? single.decode(Double.self) {
            value = legacyValue
            updatedAt = 0
            return
        }
        let container = try decoder.container(keyedBy: CodingKeys.self)
        value = try container.decode(Double.self, forKey: .value)
        updatedAt = try container.decodeIfPresent(Int64.self, forKey: .updatedAt) ?? 0
    }
}

func nextEntryId(offset: Int = 0) -> Int64 {
    Int64.random(in: 1..<(1 << 53))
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

func formatFiber(_ val: Double) -> String {
    let fmt = NumberFormatter()
    fmt.locale = Locale(identifier: "it_IT")
    fmt.numberStyle = .decimal
    fmt.maximumFractionDigits = 1
    return fmt.string(from: NSNumber(value: val)) ?? "\(val)"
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

private struct SyncMacroTargetsDTO: Codable {
    var p: Double
    var c: Double
    var f: Double
}

private indirect enum SyncJSONValue: Codable {
    case string(String)
    case number(Double)
    case bool(Bool)
    case object([String: SyncJSONValue])
    case array([SyncJSONValue])
    case null

    init(from decoder: Decoder) throws {
        let value = try decoder.singleValueContainer()
        if value.decodeNil() {
            self = .null
        } else if let bool = try? value.decode(Bool.self) {
            self = .bool(bool)
        } else if let number = try? value.decode(Double.self) {
            self = .number(number)
        } else if let string = try? value.decode(String.self) {
            self = .string(string)
        } else if let object = try? value.decode([String: SyncJSONValue].self) {
            self = .object(object)
        } else if let array = try? value.decode([SyncJSONValue].self) {
            self = .array(array)
        } else {
            throw DecodingError.dataCorruptedError(in: value, debugDescription: "Valore JSON non valido.")
        }
    }

    func encode(to encoder: Encoder) throws {
        var value = encoder.singleValueContainer()
        switch self {
        case .string(let item): try value.encode(item)
        case .number(let item): try value.encode(item)
        case .bool(let item): try value.encode(item)
        case .object(let item): try value.encode(item)
        case .array(let item): try value.encode(item)
        case .null: try value.encodeNil()
        }
    }
}

private struct SyncPayloadDTO: Codable {
    var version: Int?
    var updatedAt: Int64?
    var profileUpdatedAt: Int64?
    var profile: SyncProfileDTO?
    var macroTargetsUpdatedAt: Int64?
    var macroTargets: SyncMacroTargetsDTO?
    var savedFoods: [String: SyncJSONValue]?
    var log: [String: [Entry]]?
    var weights: [String: WeightRecord]?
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
            do {
                defaults.key = try KeychainService.load(account: "api_key")
                defaults.ghToken = try KeychainService.load(account: "github_pat")
            } catch {
                credentialStorageError = error.localizedDescription
            }
            return defaults
        }
        var cfg = decoded
        let secureKey: String
        let securePat: String
        do {
            secureKey = try KeychainService.load(account: "api_key")
            securePat = try KeychainService.load(account: "github_pat")
        } catch {
            credentialStorageError = error.localizedDescription
            return decoded
        }
        cfg.key = secureKey.isEmpty ? decoded.key : secureKey
        cfg.ghToken = securePat.isEmpty ? decoded.ghToken : securePat
        if !decoded.key.isEmpty || !decoded.ghToken.isEmpty {
            do {
                try KeychainService.save(cfg.key, account: "api_key")
                try KeychainService.save(cfg.ghToken, account: "github_pat")
                var clean = cfg
                clean.key = ""
                clean.ghToken = ""
                if let data = try? JSONEncoder().encode(clean) {
                    UserDefaults.standard.set(data, forKey: cfgKey)
                }
            } catch {
                credentialStorageError = error.localizedDescription
            }
        }
        return cfg
    }

    private static var credentialStorageError: String?

    static func consumeCredentialStorageError() -> String? {
        defer { credentialStorageError = nil }
        return credentialStorageError
    }

    static func saveCfg(_ cfg: Cfg) throws {
        try KeychainService.save(cfg.key, account: "api_key")
        try KeychainService.save(cfg.ghToken, account: "github_pat")
        var stored = cfg
        stored.key = ""
        stored.ghToken = ""
        let data = try JSONEncoder().encode(stored)
        UserDefaults.standard.set(data, forKey: cfgKey)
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

    static func loadWeights() -> [String: WeightRecord] {
        guard let data = UserDefaults.standard.data(forKey: weightsKey),
              let decoded = try? JSONDecoder().decode([String: WeightRecord].self, from: data) else {
            return [:]
        }
        return decoded
    }

    static func saveWeights(_ weights: [String: WeightRecord]) {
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
    private struct GitHubResponse {
        let status: Int
        let data: Data
    }

    static func sync(
        cfg: Cfg,
        localLog: [String: [Entry]],
        localWeights: [String: WeightRecord],
        localDeleted: Set<Int64>
    ) async throws -> (Cfg, [String: [Entry]], [String: WeightRecord], Set<Int64>, String) {
        let token = cfg.ghToken.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !token.isEmpty else { throw SyncError(message: "Token GitHub mancante") }

        var activeGistId = cfg.gistId.trimmingCharacters(in: .whitespacesAndNewlines)

        if !activeGistId.isEmpty {
            let response = try await githubRequest(url: "https://api.github.com/gists/\(activeGistId)", method: "GET", token: token)
            if response.status == 404 {
                activeGistId = ""
            } else if response.status != 200 {
                throw SyncError(message: "Errore Gist (\(response.status))")
            }
        }

        if activeGistId.isEmpty {
            let response = try await githubRequest(url: "https://api.github.com/gists?per_page=50", method: "GET", token: token)
            guard (200...299).contains(response.status) else {
                throw SyncError(message: "Token GitHub non valido (\(response.status))")
            }
            if let arr = try? JSONSerialization.jsonObject(with: response.data) as? [[String: Any]] {
                for g in arr {
                    if let files = g["files"] as? [String: Any], files[SYNC_FILENAME] != nil,
                       let foundId = g["id"] as? String {
                        activeGistId = foundId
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
            let response = try await githubRequest(url: "https://api.github.com/gists", method: "POST", token: token, body: bodyData)
            guard (200...299).contains(response.status),
                  let json = try? JSONSerialization.jsonObject(with: response.data) as? [String: Any],
                  let newId = json["id"] as? String else {
                throw SyncError(message: "Creazione Gist fallita (\(response.status))")
            }
            var updatedCfg = cfg
            updatedCfg.gistId = newId
            return (updatedCfg, localLog, localWeights, localDeleted, "Gist creato & sincronizzato")
        }

        do {
            let current = try await githubRequest(url: "https://api.github.com/gists/\(activeGistId)", method: "GET", token: token)
            guard current.status == 200 else {
                throw SyncError(message: "Lettura Gist fallita (\(current.status))")
            }
            let content = try await extractSyncContent(from: current.data, token: token)
            guard let contentData = content.data(using: .utf8) else {
                throw SyncError(message: "Contenuto Gist non leggibile.")
            }
            let remote = try JSONDecoder().decode(SyncPayloadDTO.self, from: contentData)
            guard remote.version != nil || remote.profile != nil || remote.macroTargets != nil || remote.log != nil || remote.weights != nil || remote.deletedIds != nil else {
                throw SyncError(message: "Formato Gist non riconosciuto; sync interrotto per proteggere lo storico.")
            }

            var mergedCfg = cfg
            mergedCfg.gistId = activeGistId
            var mergedDeleted = localDeleted
            mergedDeleted.formUnion(remote.deletedIds ?? [])
            if let profile = remote.profile {
                let profileUpdatedAt = remote.profileUpdatedAt ?? 0
                guard (10...120).contains(profile.age),
                      (100...250).contains(profile.h),
                      profile.w.isFinite, (30...350).contains(profile.w),
                      profile.act.isFinite, (1...3).contains(profile.act),
                      (0...2500).contains(profile.def),
                      profileUpdatedAt >= 0 else {
                    throw SyncError(message: "Il profilo remoto non è valido; sync interrotto per proteggere i dati.")
                }
                if profileUpdatedAt > mergedCfg.profileUpdatedAt {
                mergedCfg.male = profile.male
                mergedCfg.age = profile.age
                mergedCfg.h = profile.h
                mergedCfg.w = profile.w
                mergedCfg.act = profile.act
                mergedCfg.def = profile.def
                    mergedCfg.profileUpdatedAt = profileUpdatedAt
                }
            }
            if let targets = remote.macroTargets {
                let updatedAt = remote.macroTargetsUpdatedAt ?? 0
                guard [targets.p, targets.c, targets.f].allSatisfy({ $0.isFinite && (0...2000).contains($0) }),
                      updatedAt >= 0 else {
                    throw SyncError(message: "Gli obiettivi macro remoti non sono validi; sync interrotto per proteggere i dati.")
                }
                if updatedAt > mergedCfg.macroTargetsUpdatedAt {
                    mergedCfg.macroTargets = MacroTargets(p: targets.p, c: targets.c, f: targets.f)
                    mergedCfg.macroTargetsUpdatedAt = updatedAt
                }
            }
            let remoteLog = remote.log ?? [:]
            var mergedLog: [String: [Entry]] = [:]
            for day in Set(localLog.keys).union(remoteLog.keys) {
                var orderedIds: [Int64] = []
                var byId: [Int64: Entry] = [:]
                for item in (remoteLog[day] ?? []) where !mergedDeleted.contains(item.id) {
                    if byId[item.id] == nil { orderedIds.append(item.id) }
                    byId[item.id] = item
                }
                for item in (localLog[day] ?? []) where !mergedDeleted.contains(item.id) {
                    if byId[item.id] == nil { orderedIds.append(item.id) }
                    if let existing = byId[item.id], item.updatedAt < existing.updatedAt { continue }
                    byId[item.id] = item
                }
                let dayList = orderedIds.compactMap { byId[$0] }
                if !dayList.isEmpty { mergedLog[day] = dayList }
            }

            var mergedWeights = remote.weights ?? [:]
            for record in mergedWeights.values {
                guard record.value.isFinite, (30...350).contains(record.value), record.updatedAt >= 0 else {
                    throw SyncError(message: "Il Gist contiene una pesata non valida; sync interrotto per proteggere lo storico.")
                }
            }
            for (day, local) in localWeights {
                if let existing = mergedWeights[day], existing.updatedAt > local.updatedAt { continue }
                mergedWeights[day] = local
            }

            let trimmedDeleted = Set(Array(mergedDeleted).suffix(500))
            let finalPayload = try encodePayload(
                cfg: mergedCfg,
                log: mergedLog,
                weights: mergedWeights,
                deleted: trimmedDeleted,
                savedFoods: remote.savedFoods
            )
            let patchObj: [String: Any] = ["files": [SYNC_FILENAME: ["content": finalPayload]]]
            let patchData = try JSONSerialization.data(withJSONObject: patchObj)
            let patch = try await githubRequest(
                url: "https://api.github.com/gists/\(activeGistId)",
                method: "PATCH",
                token: token,
                body: patchData
            )
            guard (200...299).contains(patch.status) else {
                let detail = githubErrorDetail(from: patch.data)
                throw SyncError(message: "Aggiornamento Gist fallito (\(patch.status))\(detail.isEmpty ? "" : ": \(detail)")")
            }
            let tf = DateFormatter()
            tf.dateFormat = "HH:mm"
            return (mergedCfg, mergedLog, mergedWeights, trimmedDeleted, "Sincronizzato alle \(tf.string(from: Date()))")
        }
        throw SyncError(message: "Sincronizzazione Gist terminata senza risultato.")
    }

    private static func githubRequest(url: String, method: String, token: String, body: Data? = nil) async throws -> GitHubResponse {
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
        let httpResponse = response as? HTTPURLResponse
        return GitHubResponse(status: httpResponse?.statusCode ?? 0, data: data)
    }

    private static func githubErrorDetail(from data: Data) -> String {
        guard let payload = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            return String(data: data, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines).prefix(240).description ?? ""
        }
        var details = [payload["message"] as? String ?? ""]
        if let errors = payload["errors"] as? [Any] {
            details.append(contentsOf: errors.map { error in
                if let text = error as? String { return text }
                if let object = error as? [String: Any] {
                    return ["resource", "field", "code", "message"]
                        .compactMap { object[$0] as? String }
                        .joined(separator: " ")
                }
                return ""
            })
        }
        return details.filter { !$0.isEmpty }.joined(separator: "; ")
            .replacingOccurrences(of: "\n", with: " ")
            .prefix(240)
            .description
    }

    private static func extractSyncContent(from data: Data, token: String) async throws -> String {
        guard let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let files = root["files"] as? [String: Any],
              let target = files[SYNC_FILENAME] as? [String: Any] else {
            throw SyncError(message: "Il Gist non contiene il file di sincronizzazione; nessun dato è stato modificato.")
        }
        if target["truncated"] as? Bool == true {
            guard let rawURLString = target["raw_url"] as? String,
                  let rawURL = URL(string: rawURLString),
                  rawURL.scheme == "https",
                  rawURL.host?.lowercased() == "gist.githubusercontent.com" else {
                throw SyncError(message: "URL Gist raw non valido; sync interrotto per proteggere lo storico.")
            }
            var request = URLRequest(url: rawURL)
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
            let (rawData, response) = try await URLSession.shared.data(for: request)
            guard (response as? HTTPURLResponse)?.statusCode == 200,
                  let content = String(data: rawData, encoding: .utf8) else {
                throw SyncError(message: "Download del contenuto Gist completo fallito.")
            }
            return content
        }
        guard let content = target["content"] as? String else {
            throw SyncError(message: "Contenuto Gist mancante o illeggibile.")
        }
        return content
    }

    private static func encodePayload(
        cfg: Cfg,
        log: [String: [Entry]],
        weights: [String: WeightRecord],
        deleted: Set<Int64>,
        savedFoods: [String: SyncJSONValue]? = nil
    ) throws -> String {
        let dto = SyncPayloadDTO(
            version: 2,
            updatedAt: Int64(Date().timeIntervalSince1970 * 1000.0),
            profileUpdatedAt: cfg.profileUpdatedAt,
            profile: SyncProfileDTO(male: cfg.male, age: cfg.age, h: cfg.h, w: cfg.w, act: cfg.act, def: cfg.def),
            macroTargetsUpdatedAt: cfg.macroTargetsUpdatedAt,
            macroTargets: SyncMacroTargetsDTO(p: cfg.macroTargets.p, c: cfg.macroTargets.c, f: cfg.macroTargets.f),
            savedFoods: savedFoods,
            log: log.filter { !$0.value.isEmpty },
            weights: weights,
            deletedIds: Array(deleted).suffix(500).map { $0 }
        )
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        let data = try encoder.encode(dto)
        guard var payload = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            throw SyncError(message: "Impossibile serializzare i dati di sincronizzazione.")
        }
        if savedFoods == nil { payload.removeValue(forKey: "savedFoods") }
        let payloadData = try JSONSerialization.data(withJSONObject: payload, options: [.prettyPrinted, .sortedKeys])
        return String(data: payloadData, encoding: .utf8) ?? "{}"
    }
}