import Foundation
import UIKit

enum AiService {
    private static let promptText = """
    Sei un nutrizionista. Stima calorie e nutrienti di ciò che descrive l’utente: usa i grammi indicati, altrimenti una porzione tipica. Rispondi SOLO con JSON nel formato {"items":[{"name":"...","kcal":0,"p":0,"c":0,"f":0,"fiber":0}]}, con p, c, f e fiber (fibre alimentari) in grammi e un elemento per ogni alimento. Le fibre sono già incluse nei carboidrati: non sommarle una seconda volta.
    """

    private static let promptVision = """
    Sei un nutrizionista. Analizza questa foto (piatto di cibo oppure tabella/etichetta nutrizionale). Se è un’etichetta nutrizionale, calcola i valori considerando eventuali grammi o porzioni indicati dall’utente (altrimenti per 100g o 1 porzione). Se è un piatto, stima alimenti, porzioni, calorie e nutrienti. Rispondi SOLO con JSON nel formato {"items":[{"name":"...","kcal":0,"p":0,"c":0,"f":0,"fiber":0}]}, con p, c, f e fiber (fibre alimentari) in grammi. Le fibre sono già incluse nei carboidrati: non sommarle una seconda volta.
    """

    static func estimateText(cfg: Cfg, text: String, meal: String) async throws -> [Entry] {
        let messages: [[String: Any]] = [
            ["role": "system", "content": promptText],
            ["role": "user", "content": text]
        ]
        let model = cfg.model.trimmingCharacters(in: .whitespacesAndNewlines)
        return try await callOpenAiCompatible(
            cfg: cfg,
            model: model.isEmpty ? "llama-3.3-70b-versatile" : model,
            messages: messages,
            meal: meal
        )
    }

    static func estimateImage(cfg: Cfg, image: UIImage, note: String, meal: String) async throws -> [Entry] {
        let dataUrl = try compressImageToDataUrl(image: image)
        let trimmedNote = note.trimmingCharacters(in: .whitespacesAndNewlines)
        let userText = trimmedNote.isEmpty
            ? "Analizza questo piatto o questa etichetta nutrizionale."
            : "Analizza questa foto. Note utente: \(trimmedNote)"

        let visionTrimmed = cfg.visionModel.trimmingCharacters(in: .whitespacesAndNewlines)
        let fallbackModel = cfg.model.trimmingCharacters(in: .whitespacesAndNewlines)
        let activeModel = !visionTrimmed.isEmpty
            ? visionTrimmed
            : (!fallbackModel.isEmpty ? fallbackModel : "meta-llama/llama-4-scout-17b-16e-instruct")

        let messages: [[String: Any]] = [
            ["role": "system", "content": promptVision],
            [
                "role": "user",
                "content": [
                    ["type": "text", "text": userText],
                    ["type": "image_url", "image_url": ["url": dataUrl]]
                ]
            ]
        ]
        return try await callOpenAiCompatible(cfg: cfg, model: activeModel, messages: messages, meal: meal)
    }

    private static func compressImageToDataUrl(image: UIImage, maxDim: CGFloat = 1024, quality: CGFloat = 0.82) throws -> String {
        let size = image.size
        guard size.width > 0, size.height > 0 else {
            throw SyncError(message: "Immagine non valida.")
        }
        var targetSize = size
        if size.width > maxDim || size.height > maxDim {
            if size.width > size.height {
                targetSize = CGSize(width: maxDim, height: (size.height * maxDim / size.width).rounded())
            } else {
                targetSize = CGSize(width: (size.width * maxDim / size.height).rounded(), height: maxDim)
            }
        }
        let renderer = UIGraphicsImageRenderer(size: targetSize)
        let resized = renderer.image { _ in
            image.draw(in: CGRect(origin: .zero, size: targetSize))
        }
        guard let jpegData = resized.jpegData(compressionQuality: quality) else {
            throw SyncError(message: "Errore compressione immagine.")
        }
        return "data:image/jpeg;base64,\(jpegData.base64EncodedString())"
    }

    private static func callOpenAiCompatible(
        cfg: Cfg,
        model: String,
        messages: [[String: Any]],
        meal: String
    ) async throws -> [Entry] {
        let apiKey = cfg.key.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !apiKey.isEmpty else {
            throw SyncError(message: "Inserisci il Token API IA nelle Impostazioni.")
        }

        var endpointStr = cfg.url.trimmingCharacters(in: .whitespacesAndNewlines)
        while endpointStr.hasSuffix("/") { endpointStr.removeLast() }
        if !endpointStr.hasSuffix("/chat/completions") {
            endpointStr += "/chat/completions"
        }
        guard let url = URL(string: endpointStr) else {
            throw SyncError(message: "Endpoint IA non valido.")
        }
        let localHosts: Set<String> = ["localhost", "127.0.0.1", "::1", "[::1]"]
        guard url.user == nil,
              url.password == nil,
              url.scheme == "https" || (url.scheme == "http" && localHosts.contains(url.host?.lowercased() ?? "")) else {
            throw SyncError(message: "L’endpoint IA deve usare HTTPS (HTTP è consentito solo su localhost).")
        }

        func sendRequest(useJsonFormat: Bool) async throws -> (Int, Data) {
            var body: [String: Any] = [
                "model": model,
                "temperature": 0.2,
                "messages": messages
            ]
            if useJsonFormat {
                body["response_format"] = ["type": "json_object"]
            }
            var req = URLRequest(url: url)
            req.httpMethod = "POST"
            req.timeoutInterval = 60
            req.setValue("application/json; charset=utf-8", forHTTPHeaderField: "Content-Type")
            req.setValue("Bearer \(apiKey)", forHTTPHeaderField: "Authorization")
            req.httpBody = try JSONSerialization.data(withJSONObject: body)

            let (data, resp) = try await URLSession.shared.data(for: req)
            let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
            return (code, data)
        }

        var (code, data) = try await sendRequest(useJsonFormat: true)
        if code == 400 {
            let errTxt = String(data: data, encoding: .utf8) ?? ""
            if errTxt.lowercased().contains("response_format") {
                (code, data) = try await sendRequest(useJsonFormat: false)
            } else {
                throw SyncError(message: "Errore API (400): \(errTxt.prefix(140))")
            }
        }

        guard (200...299).contains(code) else {
            let errTxt = String(data: data, encoding: .utf8) ?? ""
            throw SyncError(message: "Errore API (\(code)): \(errTxt.prefix(140))")
        }

        guard let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let choices = root["choices"] as? [[String: Any]],
              let message = choices.first?["message"] as? [String: Any],
              let rawContent = message["content"] as? String,
              let parsed = firstJSONObject(in: rawContent) else {
            throw SyncError(message: "Risposta IA non valida. Riprova.")
        }

        let rawItems: [[String: Any]]
        if let arr = parsed["items"] as? [[String: Any]] {
            rawItems = arr
        } else if parsed["kcal"] != nil {
            rawItems = [parsed]
        } else {
            throw SyncError(message: "Nessun alimento riconosciuto. Riprova.")
        }

        guard !rawItems.isEmpty else {
            throw SyncError(message: "Nessun alimento riconosciuto. Riprova.")
        }

        let validMeal = MEALS.contains(meal) ? meal : "Pranzo"
        return try rawItems.enumerated().map { idx, obj in
            let name = (obj["name"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? "Alimento"
            return Entry(
                id: nextEntryId(offset: idx),
                name: String((name.isEmpty ? "Alimento" : name).prefix(80)),
                kcal: try boundedNutrition(obj["kcal"], maximum: 20000),
                p: try boundedNutrition(obj["p"], maximum: 2000),
                c: try boundedNutrition(obj["c"], maximum: 2000),
                f: try boundedNutrition(obj["f"], maximum: 2000),
                meal: validMeal,
                fiber: try boundedNutrition(obj["fiber"], maximum: 2000)
            )
        }
    }

    private static func firstJSONObject(in raw: String) -> [String: Any]? {
        let characters = Array(raw)
        guard let start = characters.firstIndex(of: "{") else { return nil }
        var depth = 0
        var inString = false
        var escaped = false
        for index in start..<characters.count {
            let character = characters[index]
            if inString {
                if escaped {
                    escaped = false
                } else if character == "\\" {
                    escaped = true
                } else if character == "\"" {
                    inString = false
                }
                continue
            }
            if character == "\"" {
                inString = true
            } else if character == "{" {
                depth += 1
            } else if character == "}" {
                depth -= 1
                if depth == 0 {
                    let json = String(characters[start...index])
                    guard let data = json.data(using: .utf8) else { return nil }
                    return try? JSONSerialization.jsonObject(with: data) as? [String: Any]
                }
            }
        }
        return nil
    }

    private static func boundedNutrition(_ value: Any?, maximum: Double) throws -> Double {
        let number = doubleVal(value)
        guard number.isFinite else {
            throw SyncError(message: "La risposta IA contiene valori nutrizionali non validi.")
        }
        return min(maximum, max(0, number))
    }

    private static func doubleVal(_ any: Any?) -> Double {
        guard let any else { return 0.0 }
        if let d = any as? Double { return d }
        if let i = any as? Int { return Double(i) }
        if let s = any as? String { return Double(s.replacingOccurrences(of: ",", with: ".")) ?? .nan }
        return .nan
    }
}