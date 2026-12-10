import SwiftUI
import PhotosUI
import Foundation
import UIKit

@main
struct CalorAIApp: App {
    var body: some Scene {
        WindowGroup {
            ContentView()
        }
    }
}

struct IOSUpdateAlert: Identifiable {
    let id = UUID()
    let version: String
    let url: URL
}

private struct EntrySheetPresentation: Identifiable {
    let id = UUID()
    let entry: Entry?
    let defaultMeal: String
}

private struct GitHubReleaseAsset: Decodable {
    let name: String
}

private struct GitHubRelease: Decodable {
    let tag_name: String
    let html_url: String
    let prerelease: Bool
    let assets: [GitHubReleaseAsset]
}

private struct SemanticVersion: Comparable, Equatable {
    let major: Int
    let minor: Int
    let patch: Int
    let prerelease: [String]?

    static func parse(_ rawValue: String, requiresVPrefix: Bool = false) -> Self? {
        var value = rawValue
        if value.hasPrefix("v") {
            value.removeFirst()
        } else if requiresVPrefix {
            return nil
        }

        let pattern = #"^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$"#
        guard value.range(of: pattern, options: .regularExpression) != nil else { return nil }

        let withoutBuild = value.split(separator: "+", maxSplits: 1, omittingEmptySubsequences: false)[0]
        let coreAndPrerelease = withoutBuild.split(separator: "-", maxSplits: 1, omittingEmptySubsequences: false)
        let components = coreAndPrerelease[0].split(separator: ".", omittingEmptySubsequences: false)
        guard components.count == 3,
              let major = Int(components[0]),
              let minor = Int(components[1]),
              let patch = Int(components[2]) else {
            return nil
        }
        let prerelease = coreAndPrerelease.count == 2
            ? String(coreAndPrerelease[1]).split(separator: ".", omittingEmptySubsequences: false).map(String.init)
            : nil
        return Self(major: major, minor: minor, patch: patch, prerelease: prerelease)
    }

    static func < (lhs: Self, rhs: Self) -> Bool {
        if lhs.major != rhs.major { return lhs.major < rhs.major }
        if lhs.minor != rhs.minor { return lhs.minor < rhs.minor }
        if lhs.patch != rhs.patch { return lhs.patch < rhs.patch }

        guard let leftPrerelease = lhs.prerelease else { return false }
        guard let rightPrerelease = rhs.prerelease else { return true }
        for index in 0..<min(leftPrerelease.count, rightPrerelease.count) {
            let left = leftPrerelease[index]
            let right = rightPrerelease[index]
            let leftIsNumeric = left.utf8.allSatisfy { (48...57).contains($0) }
            let rightIsNumeric = right.utf8.allSatisfy { (48...57).contains($0) }
            if leftIsNumeric && rightIsNumeric {
                if left.count != right.count { return left.count < right.count }
                if left != right { return left < right }
            } else if leftIsNumeric != rightIsNumeric {
                return leftIsNumeric
            } else if left != right {
                return left < right
            }
        }
        return leftPrerelease.count < rightPrerelease.count
    }
}

extension View {
    @ViewBuilder
    func liquidGlass(cornerRadius: CGFloat = 24) -> some View {
        if #available(iOS 26.0, *) {
            self.glassEffect(.regular, in: .rect(cornerRadius: cornerRadius))
        } else {
            self
                .background(.ultraThinMaterial)
                .clipShape(RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                        .stroke(Color.primary.opacity(0.10), lineWidth: 0.8)
                )
        }
    }
}

struct ContentView: View {
    @State private var cfg: Cfg = LocalStorage.loadCfg()
    @State private var log: [String: [Entry]] = LocalStorage.loadLog()
    @State private var weights: [String: WeightRecord] = LocalStorage.loadWeights()
    @State private var deletedIds: Set<Int64> = LocalStorage.loadDeleted()

    @State private var currentDate: String = DateHelper.string()
    @State private var selectedMeal: String = "Pranzo"
    @State private var chartRange: Int = 7
    @State private var foodQuery: String = ""
    @State private var statusMsg: String = ""
    @State private var statusIsInfo: Bool = false
    @State private var busy: Bool = false
    @State private var isSyncing: Bool = false
    @State private var syncTask: Task<Void, Never>? = nil
    @State private var pendingSync = false
    @State private var pendingManualSync = false

    @State private var settingsOpen: Bool = false
    @State private var entrySheet: EntrySheetPresentation?
    @State private var weightModalOpen: Bool = false

    @State private var selectedPhotoItem: PhotosPickerItem? = nil
    @State private var cameraOpen: Bool = false
    @State private var updateAlert: IOSUpdateAlert? = nil

    private var targetInfo: TargetInfo { calcTarget(cfg) }

    private var dayEntries: [Entry] { log[currentDate] ?? [] }

    private var totalKcal: Double { dayEntries.reduce(0) { $0 + $1.kcal } }
    private var totalP: Double { dayEntries.reduce(0) { $0 + $1.p } }
    private var totalC: Double { dayEntries.reduce(0) { $0 + $1.c } }
    private var totalF: Double { dayEntries.reduce(0) { $0 + $1.f } }
    private var totalFiber: Double { dayEntries.reduce(0) { $0 + $1.fiber } }

    private var groupedMeals: [(String, [Entry])] {
        MEALS.compactMap { meal in
            let items = dayEntries.filter { ($0.meal.isEmpty ? "Pranzo" : $0.meal) == meal }
            return items.isEmpty ? nil : (meal, items)
        }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    headerCard
                    ringCard
                    historyCard
                    mealsCard
                }
                .padding(.horizontal, 16)
                .padding(.top, 8)
                .padding(.bottom, 28)
            }
            .background(AppTheme.bg.ignoresSafeArea())
            .navigationBarHidden(true)
        }
        .task {
            if let error = LocalStorage.consumeCredentialStorageError() {
                statusMsg = "Migrazione credenziali Keychain fallita: \(error)"
                statusIsInfo = false
            }
            if !cfg.ghToken.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                await runSync(manual: false)
            }
            await checkForIOSUpdate()
        }
        .alert(item: $updateAlert) { update in
            Alert(
                title: Text("Aggiornamento disponibile"),
                message: Text("È disponibile CalorAI \(update.version). Apri la release per i dettagli di aggiornamento."),
                primaryButton: .default(Text("Apri release")) {
                    UserDefaults.standard.set(update.version, forKey: "lastSeenAvailableVersion")
                    UIApplication.shared.open(update.url)
                },
                secondaryButton: .cancel(Text("Più tardi")) {
                    UserDefaults.standard.set(update.version, forKey: "lastSeenAvailableVersion")
                }
            )
        }
        .onChange(of: selectedPhotoItem) { newItem in
            guard let item = newItem else { return }
            Task {
                defer { selectedPhotoItem = nil }
                if let data = try? await item.loadTransferable(type: Data.self),
                   let uiImg = UIImage(data: data) {
                    await handleImageEstimate(uiImg)
                }
            }
        }
        .sheet(isPresented: $cameraOpen) {
            CameraPickerView { uiImg in
                Task { await handleImageEstimate(uiImg) }
            }
        }
        .sheet(isPresented: $settingsOpen) {
            SettingsSheet(cfg: cfg) { updated in
                var withTs = updated
                let profileChanged = withTs.male != cfg.male ||
                    withTs.age != cfg.age ||
                    withTs.h != cfg.h ||
                    withTs.w != cfg.w ||
                    withTs.act != cfg.act ||
                    withTs.def != cfg.def
                withTs.profileUpdatedAt = profileChanged
                    ? Int64(Date().timeIntervalSince1970 * 1000.0)
                    : cfg.profileUpdatedAt
                do {
                    try LocalStorage.saveCfg(withTs)
                } catch {
                    statusMsg = "Salvataggio credenziali fallito: \(error.localizedDescription)"
                    statusIsInfo = false
                    return
                }
                cfg = withTs
                settingsOpen = false
                Task { await runSync(manual: true) }
            }
        }
        .sheet(item: $entrySheet) { presentation in
            EntrySheet(entry: presentation.entry, defaultMeal: presentation.defaultMeal) { saved in
                var dayList = log[currentDate] ?? []
                if presentation.entry != nil {
                    dayList = dayList.map { $0.id == saved.id ? saved : $0 }
                } else {
                    dayList.append(saved)
                }
                log[currentDate] = dayList
                LocalStorage.saveLog(log)
                entrySheet = nil
                Task { await runSync(manual: false) }
            }
        }
        .sheet(isPresented: $weightModalOpen) {
            WeightSheet(date: currentDate, initialWeight: weights[currentDate]?.value ?? cfg.w) { val in
                weights[currentDate] = WeightRecord(value: val)
                LocalStorage.saveWeights(weights)
                if currentDate == DateHelper.string() {
                    if cfg.w != val {
                        var updatedCfg = cfg
                        updatedCfg.w = val
                        updatedCfg.profileUpdatedAt = Int64(Date().timeIntervalSince1970 * 1000.0)
                        do {
                            try LocalStorage.saveCfg(updatedCfg)
                            cfg = updatedCfg
                        } catch {
                            statusMsg = "Salvataggio credenziali fallito: \(error.localizedDescription)"
                            statusIsInfo = false
                        }
                    }
                }
                weightModalOpen = false
                Task { await runSync(manual: false) }
            }
        }
    }

    private var headerCard: some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text("CalorAI")
                    .font(.title2.bold())
                    .foregroundStyle(AppTheme.tx)
                HStack(spacing: 6) {
                    Circle()
                        .fill(cfg.ghToken.isEmpty ? AppTheme.mt : AppTheme.ac)
                        .frame(width: 7, height: 7)
                    Text(cfg.ghToken.isEmpty ? "Sync non configurato" : "Gist attivo")
                        .font(.caption)
                        .foregroundStyle(AppTheme.mt)
                }
            }
            Spacer()
            if !cfg.ghToken.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                Button {
                    Task { await runSync(manual: true) }
                } label: {
                    if isSyncing {
                        ProgressView().tint(AppTheme.ac).frame(width: 20, height: 20)
                    } else {
                        Image(systemName: "arrow.triangle.2.circlepath")
                            .foregroundStyle(AppTheme.ac)
                    }
                }
                .disabled(isSyncing)
                .padding(8)
                .background(AppTheme.sf)
                .clipShape(RoundedRectangle(cornerRadius: 10))
                .overlay(RoundedRectangle(cornerRadius: 10).stroke(AppTheme.ln, lineWidth: 1))
            }
            Button("Impostazioni") {
                settingsOpen = true
            }
            .font(.subheadline.weight(.medium))
            .foregroundStyle(AppTheme.tx)
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .background(AppTheme.sf)
            .clipShape(RoundedRectangle(cornerRadius: 10))
            .overlay(RoundedRectangle(cornerRadius: 10).stroke(AppTheme.ln, lineWidth: 1))
        }
        .padding(.vertical, 4)
    }

    private var ringCard: some View {
        let rem = targetInfo.t - Int(totalKcal.rounded())
        let over = rem < 0
        let progress = targetInfo.t > 0 ? min(totalKcal / Double(targetInfo.t), 1.0) : 0.0

        return VStack(spacing: 12) {
            HStack {
                Button {
                    currentDate = DateHelper.shift(currentDate, days: -1)
                    if !busy { statusMsg = "" }
                } label: {
                    Image(systemName: "chevron.left").foregroundStyle(AppTheme.ac).padding(8)
                }
                Spacer()
                Button {
                    currentDate = DateHelper.string()
                    if !busy { statusMsg = "" }
                } label: {
                    Text(DateHelper.displayLabel(for: currentDate))
                        .font(.headline)
                        .foregroundStyle(AppTheme.tx)
                }
                Spacer()
                Button {
                    currentDate = DateHelper.shift(currentDate, days: 1)
                    if !busy { statusMsg = "" }
                } label: {
                    Image(systemName: "chevron.right").foregroundStyle(AppTheme.ac).padding(8)
                }
            }

            ZStack {
                Circle()
                    .stroke(AppTheme.bg, lineWidth: 14)
                Circle()
                    .trim(from: 0, to: progress)
                    .stroke(
                        over ? AppTheme.wa : AppTheme.ac,
                        style: StrokeStyle(lineWidth: 14, lineCap: .round)
                    )
                    .rotationEffect(.degrees(-90))
                    .animation(.easeOut(duration: 0.4), value: progress)

                VStack(spacing: 2) {
                    Text(formatInt(Double(abs(rem))))
                        .font(.system(size: 38, weight: .bold, design: .serif))
                        .foregroundStyle(AppTheme.tx)
                    Text(over ? "kcal oltre l’obiettivo" : "kcal rimaste")
                        .font(.caption)
                        .foregroundStyle(AppTheme.mt)
                }
            }
            .frame(width: 204, height: 204)
            .padding(.vertical, 4)

            Text("Obiettivo \(formatInt(Double(targetInfo.t))) kcal · mantenimento \(formatInt(targetInfo.tdee))\(targetInfo.clamped ? " · min" : "")")
                .font(.caption)
                .foregroundStyle(AppTheme.mt)

            LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 8) {
                macroBox(label: "Proteine", value: totalP, target: cfg.macroTargets.p)
                macroBox(label: "Carboidrati", value: totalC, target: cfg.macroTargets.c)
                macroBox(label: "Grassi", value: totalF, target: cfg.macroTargets.f)
                macroBox(label: "Fibre", value: totalFiber, target: nil)
            }
        }
        .padding(16)
        .liquidGlass(cornerRadius: 24)
    }

    private func macroBox(label: String, value: Double, target: Double?) -> some View {
        VStack(spacing: 2) {
            Text(target.map { "\(formatInt(value)) / \(formatInt($0)) g" } ?? "\(formatFiber(value)) g")
                .font(.subheadline.bold())
                .foregroundStyle(AppTheme.tx)
            Text(label)
                .font(.caption2)
                .foregroundStyle(AppTheme.mt)
            if let target {
                GeometryReader { geometry in
                    ZStack(alignment: .leading) {
                        Capsule().fill(AppTheme.ln)
                        Capsule().fill(value > target ? AppTheme.wa : AppTheme.ac)
                            .frame(width: geometry.size.width * (target > 0 ? min(value / target, 1) : 0))
                    }
                }
                .frame(height: 4)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 10)
        .background(AppTheme.bg)
        .clipShape(RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(AppTheme.ln, lineWidth: 1))
    }

    private var historyCard: some View {
        let days = (0..<chartRange).reversed().map { offset -> (String, Double) in
            let dStr = DateHelper.shift(DateHelper.string(), days: -offset)
            let kcal = (log[dStr] ?? []).reduce(0) { $0 + $1.kcal }
            return (dStr, kcal)
        }
        let nonZero = days.map(\.1).filter { $0 > 0 }
        let avgKcal = nonZero.isEmpty ? 0.0 : nonZero.reduce(0, +) / Double(nonZero.count)

        let weightPoints = (0..<chartRange).reversed().compactMap { offset -> (String, Double, Int)? in
            let dStr = DateHelper.shift(DateHelper.string(), days: -offset)
            guard let wVal = weights[dStr]?.value else { return nil }
            return (dStr, wVal, chartRange - 1 - offset)
        }

        return VStack(alignment: .leading, spacing: 12) {
            HStack {
                HStack(spacing: 4) {
                    ForEach([7, 30], id: \.self) { r in
                        Button("\(r) giorni") {
                            chartRange = r
                        }
                        .font(.caption.weight(chartRange == r ? .semibold : .regular))
                        .foregroundStyle(chartRange == r ? AppTheme.ac : AppTheme.mt)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 5)
                        .background(chartRange == r ? AppTheme.sf2 : Color.clear)
                        .clipShape(RoundedRectangle(cornerRadius: 8))
                    }
                }
                .padding(3)
                .background(AppTheme.bg)
                .clipShape(RoundedRectangle(cornerRadius: 10))
                .overlay(RoundedRectangle(cornerRadius: 10).stroke(AppTheme.ln, lineWidth: 1))

                Spacer()
                Text("Media: \(formatInt(avgKcal)) kcal")
                    .font(.caption)
                    .foregroundStyle(AppTheme.mt)
            }

            HStack(alignment: .bottom, spacing: chartRange == 30 ? 3 : 6) {
                ForEach(days, id: \.0) { item in
                    let pct = targetInfo.t > 0 ? min(item.1 / Double(targetInfo.t), 1.0) : 0.0
                    let isOver = item.1 > Double(targetInfo.t)
                    let isSelected = item.0 == currentDate

                    VStack(spacing: 4) {
                        ZStack(alignment: .bottom) {
                            RoundedRectangle(cornerRadius: chartRange == 30 ? 3 : 6)
                                .fill(AppTheme.bg)
                            RoundedRectangle(cornerRadius: chartRange == 30 ? 3 : 6)
                                .fill(isOver ? AppTheme.wa : AppTheme.ac)
                                .frame(height: max(0, 64 * pct))
                        }
                        .frame(height: 64)
                        .overlay(
                            RoundedRectangle(cornerRadius: chartRange == 30 ? 3 : 6)
                                .stroke(isSelected ? AppTheme.ac : AppTheme.ln, lineWidth: 1)
                        )
                        if chartRange == 7 {
                            Text(String(DateHelper.displayLabel(for: item.0).prefix(1)))
                                .font(.caption2)
                                .foregroundStyle(isSelected ? AppTheme.ac : AppTheme.mt)
                        }
                    }
                    .frame(maxWidth: .infinity)
                    .onTapGesture {
                        currentDate = item.0
                        if !busy { statusMsg = "" }
                    }
                }
            }

            Divider().background(AppTheme.ln)

            HStack {
                if let lastW = weightPoints.last {
                    let delta = weightPoints.count > 1 ? lastW.1 - weightPoints[0].1 : nil
                    Text("Ultimo: \(String(format: "%.1f", lastW.1)) kg\(delta.map { " · \($0 >= 0 ? "+" : "")\(String(format: "%.1f", $0)) kg" } ?? "")")
                        .font(.caption)
                        .foregroundStyle((delta ?? 0) <= 0 ? AppTheme.ac : AppTheme.wa)
                } else {
                    Text("Peso attuale: \(String(format: "%.1f", weights[currentDate]?.value ?? cfg.w)) kg")
                        .font(.caption)
                        .foregroundStyle(AppTheme.mt)
                }
                Spacer()
                Button("+ Peso") {
                    weightModalOpen = true
                }
                .font(.caption.weight(.medium))
                .foregroundStyle(AppTheme.tx)
                .padding(.horizontal, 10)
                .padding(.vertical, 5)
                .background(AppTheme.bg)
                .clipShape(RoundedRectangle(cornerRadius: 8))
                .overlay(RoundedRectangle(cornerRadius: 8).stroke(AppTheme.ln, lineWidth: 1))
            }

            if !weightPoints.isEmpty {
                GeometryReader { geometry in
                    let values = weightPoints.map(\.1)
                    let minWeight = (values.min() ?? cfg.w) - 0.5
                    let span = max((values.max() ?? cfg.w) + 0.5 - minWeight, 0.5)

                    ZStack(alignment: .topLeading) {
                        Path { path in
                            for (index, point) in weightPoints.enumerated() {
                                let x = CGFloat(point.2) / CGFloat(max(chartRange - 1, 1)) * geometry.size.width
                                let y = geometry.size.height - 8 -
                                    CGFloat((point.1 - minWeight) / span) * (geometry.size.height - 16)
                                if index == 0 {
                                    path.move(to: CGPoint(x: x, y: y))
                                } else {
                                    path.addLine(to: CGPoint(x: x, y: y))
                                }
                            }
                        }
                        .stroke(AppTheme.ac, style: StrokeStyle(lineWidth: 2.5, lineCap: .round, lineJoin: .round))

                        ForEach(Array(weightPoints.enumerated()), id: \.offset) { item in
                            let point = item.element
                            let x = CGFloat(point.2) / CGFloat(max(chartRange - 1, 1)) * geometry.size.width
                            let y = geometry.size.height - 8 -
                                CGFloat((point.1 - minWeight) / span) * (geometry.size.height - 16)
                            Circle()
                                .fill(AppTheme.ac)
                                .frame(width: 7, height: 7)
                                .position(x: x, y: y)
                        }
                    }
                }
                .frame(height: 84)
                .accessibilityLabel("Andamento del peso")
            }
        }
        .padding(16)
        .liquidGlass(cornerRadius: 24)
    }

    private var mealsCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    ForEach(MEALS, id: \.self) { meal in
                        let active = selectedMeal == meal
                        Button(meal) {
                            selectedMeal = meal
                        }
                        .font(.caption.weight(active ? .semibold : .regular))
                        .foregroundStyle(active ? AppTheme.ac : AppTheme.mt)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 6)
                        .background(active ? AppTheme.ac.opacity(0.15) : AppTheme.bg)
                        .clipShape(Capsule())
                        .overlay(Capsule().stroke(active ? AppTheme.ac : AppTheme.ln, lineWidth: 1))
                    }
                }
            }

            HStack(spacing: 8) {
                TextField("Cosa hai mangiato?", text: $foodQuery)
                    .textFieldStyle(.plain)
                    .font(.subheadline)
                    .foregroundStyle(AppTheme.tx)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 10)
                    .background(AppTheme.bg)
                    .clipShape(RoundedRectangle(cornerRadius: 12))
                    .overlay(RoundedRectangle(cornerRadius: 12).stroke(AppTheme.ln, lineWidth: 1))
                    .onSubmit {
                        Task { await handleTextEstimate() }
                    }

                if UIImagePickerController.isSourceTypeAvailable(.camera) {
                    Button {
                        cameraOpen = true
                    } label: {
                        Image(systemName: "camera")
                            .foregroundStyle(AppTheme.tx)
                            .padding(10)
                            .background(AppTheme.bg)
                            .clipShape(RoundedRectangle(cornerRadius: 12))
                            .overlay(RoundedRectangle(cornerRadius: 12).stroke(AppTheme.ln, lineWidth: 1))
                    }
                    .disabled(busy)
                }

                PhotosPicker(selection: $selectedPhotoItem, matching: .images) {
                    Image(systemName: "photo")
                        .foregroundStyle(AppTheme.tx)
                        .padding(10)
                        .background(AppTheme.bg)
                        .clipShape(RoundedRectangle(cornerRadius: 12))
                        .overlay(RoundedRectangle(cornerRadius: 12).stroke(AppTheme.ln, lineWidth: 1))
                }
                .disabled(busy)

                Button("Stima") {
                    Task { await handleTextEstimate() }
                }
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(AppTheme.acDark)
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .background(AppTheme.ac)
                .clipShape(RoundedRectangle(cornerRadius: 12))
                .disabled(busy)

                Button("+") {
                    entrySheet = EntrySheetPresentation(entry: nil, defaultMeal: selectedMeal)
                }
                .font(.headline)
                .foregroundStyle(AppTheme.tx)
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
                .background(AppTheme.bg)
                .clipShape(RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(AppTheme.ln, lineWidth: 1))
                .disabled(busy)
            }

            if !statusMsg.isEmpty {
                Text(statusMsg)
                    .font(.caption)
                    .foregroundStyle(statusIsInfo ? AppTheme.ac : AppTheme.wa)
            }

            if groupedMeals.isEmpty {
                Text("Ancora niente. Seleziona il pasto, descrivi cosa hai mangiato, carica una foto oppure premi +.")
                    .font(.footnote)
                    .foregroundStyle(AppTheme.mt)
                    .frame(maxWidth: .infinity, alignment: .center)
                    .padding(.vertical, 24)
            } else {
                VStack(spacing: 12) {
                    ForEach(groupedMeals, id: \.0) { mealName, items in
                        let subtotal = items.reduce(0) { $0 + $1.kcal }
                        VStack(alignment: .leading, spacing: 6) {
                            HStack {
                                Text(mealName)
                                    .font(.caption.bold())
                                    .foregroundStyle(AppTheme.ac)
                                Spacer()
                                Text("\(formatInt(subtotal)) kcal")
                                    .font(.caption)
                                    .foregroundStyle(AppTheme.mt)
                            }
                            .padding(.bottom, 2)

                            ForEach(items) { item in
                                HStack {
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(item.name)
                                            .font(.subheadline.weight(.medium))
                                            .foregroundStyle(AppTheme.tx)
                                            .lineLimit(nil)
                                            .fixedSize(horizontal: false, vertical: true)
                                        Text("P \(formatInt(item.p)) · C \(formatInt(item.c)) · G \(formatInt(item.f)) · Fibre \(formatFiber(item.fiber)) g")
                                            .font(.caption)
                                            .foregroundStyle(AppTheme.mt)
                                    }
                                    Spacer()
                                    Text("\(formatInt(item.kcal)) kcal")
                                        .font(.subheadline.bold())
                                        .foregroundStyle(AppTheme.tx)
                                    Button("Elimina") {
                                        deleteEntry(item.id)
                                    }
                                    .font(.caption)
                                    .foregroundStyle(AppTheme.mt)
                                }
                                .padding(.vertical, 4)
                                .contentShape(Rectangle())
                                .onTapGesture {
                                    entrySheet = EntrySheetPresentation(entry: item, defaultMeal: item.meal)
                                }
                            }
                        }
                        .padding(12)
                        .background(AppTheme.bg)
                        .clipShape(RoundedRectangle(cornerRadius: 12))
                        .overlay(RoundedRectangle(cornerRadius: 12).stroke(AppTheme.ln, lineWidth: 1))
                    }
                }
            }
        }
        .padding(16)
        .liquidGlass(cornerRadius: 24)
    }

    private func handleTextEstimate() async {
        let q = foodQuery.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty, !busy else { return }
        busy = true
        let targetDay = currentDate
        let meal = selectedMeal
        statusMsg = "Sto stimando (\(meal))…"
        statusIsInfo = true
        do {
            let added = try await AiService.estimateText(cfg: cfg, text: q, meal: meal)
            log[targetDay] = (log[targetDay] ?? []) + added
            LocalStorage.saveLog(log)
            foodQuery = ""
            statusMsg = ""
            await runSync(manual: false)
        } catch {
            statusMsg = error.localizedDescription
            statusIsInfo = false
        }
        busy = false
    }

    private func handleImageEstimate(_ image: UIImage) async {
        guard !busy else { return }
        busy = true
        let targetDay = currentDate
        let meal = selectedMeal
        let note = foodQuery
        statusMsg = "Analisi foto con IA (\(meal))…"
        statusIsInfo = true
        do {
            let added = try await AiService.estimateImage(cfg: cfg, image: image, note: note, meal: meal)
            log[targetDay] = (log[targetDay] ?? []) + added
            LocalStorage.saveLog(log)
            foodQuery = ""
            statusMsg = ""
            await runSync(manual: false)
        } catch {
            statusMsg = error.localizedDescription
            statusIsInfo = false
        }
        busy = false
    }

    private func deleteEntry(_ id: Int64) {
        var dayList = (log[currentDate] ?? []).filter { $0.id != id }
        if dayList.isEmpty {
            log.removeValue(forKey: currentDate)
        } else {
            log[currentDate] = dayList
        }
        deletedIds.insert(id)
        LocalStorage.saveLog(log)
        LocalStorage.saveDeleted(deletedIds)
        Task { await runSync(manual: false) }
    }

    private func checkForIOSUpdate() async {
        guard let url = URL(string: "https://api.github.com/repos/SoSparkles/calor-ai/releases?per_page=30") else { return }
        var request = URLRequest(url: url)
        request.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
        request.setValue("2022-11-28", forHTTPHeaderField: "X-GitHub-Api-Version")
        request.setValue("CalorAI-iOS", forHTTPHeaderField: "User-Agent")

        do {
            let (data, response) = try await URLSession.shared.data(for: request)
            guard let http = response as? HTTPURLResponse, http.statusCode == 200 else { return }
            let releases = try JSONDecoder().decode([GitHubRelease].self, from: data)
            let current = (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String) ?? "0"
            let includePrereleases = current.contains("-")
            var newestRelease: GitHubRelease?
            var newestVersion: SemanticVersion?
            for release in releases {
                if release.prerelease && !includePrereleases { continue }
                guard release.assets.contains(where: { $0.name.lowercased().hasSuffix(".ipa") }),
                      let version = SemanticVersion.parse(release.tag_name, requiresVPrefix: true),
                      let releaseUrl = URL(string: release.html_url),
                      releaseUrl.scheme == "https" else {
                    continue
                }
                if let currentNewest = newestVersion, version <= currentNewest { continue }
                newestRelease = release
                newestVersion = version
            }
            guard let release = newestRelease,
                  let latestVersion = newestVersion,
                  isIOSVersion(latestVersion, newerThan: current),
                  let releaseUrl = URL(string: release.html_url) else {
                return
            }
            let latest = String(release.tag_name.dropFirst())
            if UserDefaults.standard.string(forKey: "lastSeenAvailableVersion") == latest { return }
            updateAlert = IOSUpdateAlert(version: latest, url: releaseUrl)
        } catch {
            return
        }
    }

    private func isIOSVersion(_ latest: SemanticVersion, newerThan current: String) -> Bool {
        guard let currentVersion = SemanticVersion.parse(current) else { return false }
        return currentVersion < latest
    }

    private func runSync(manual: Bool) async {
        if manual {
            syncTask?.cancel()
            syncTask = nil
            await performSync(manual: true)
            return
        }
        syncTask?.cancel()
        syncTask = Task {
            try? await Task.sleep(nanoseconds: 4_000_000_000)
            guard !Task.isCancelled else { return }
            syncTask = nil
            await performSync(manual: false)
        }
    }

    private func performSync(manual: Bool) async {
        guard !isSyncing else {
            pendingSync = true
            pendingManualSync = pendingManualSync || manual
            return
        }
        isSyncing = true
        defer {
            isSyncing = false
            if pendingSync {
                let retryManually = pendingManualSync
                pendingSync = false
                pendingManualSync = false
                Task { await runSync(manual: retryManually) }
            }
        }
        do {
            let (newCfg, newLog, newWeights, newDeleted, text) = try await GistSyncService.sync(
                cfg: cfg,
                localLog: log,
                localWeights: weights,
                localDeleted: deletedIds
            )
            if !pendingSync {
                try LocalStorage.saveCfg(newCfg)
                cfg = newCfg
                log = newLog
                weights = newWeights
                deletedIds = newDeleted
                LocalStorage.saveLog(log)
                LocalStorage.saveWeights(weights)
                LocalStorage.saveDeleted(deletedIds)
            }
            if manual && !pendingSync {
                statusMsg = text
                statusIsInfo = true
            }
        } catch {
            statusMsg = "Sync: \(error.localizedDescription)"
            statusIsInfo = false
        }
    }
}

struct CameraPickerView: UIViewControllerRepresentable {
    let onImage: (UIImage) -> Void
    @Environment(\.dismiss) private var dismiss

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ uiViewController: UIImagePickerController, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let parent: CameraPickerView
        init(_ parent: CameraPickerView) { self.parent = parent }

        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey : Any]) {
            if let img = info[.originalImage] as? UIImage {
                parent.onImage(img)
            }
            parent.dismiss()
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
            parent.dismiss()
        }
    }
}

struct EntrySheet: View {
    let entry: Entry?
    let defaultMeal: String
    let onSave: (Entry) -> Void
    @Environment(\.dismiss) private var dismiss

    @State private var meal: String
    @State private var name: String
    @State private var kcal: String
    @State private var p: String
    @State private var c: String
    @State private var f: String
    @State private var fiber: String

    init(entry: Entry?, defaultMeal: String, onSave: @escaping (Entry) -> Void) {
        self.entry = entry
        self.defaultMeal = defaultMeal
        self.onSave = onSave
        _meal = State(initialValue: entry?.meal ?? defaultMeal)
        _name = State(initialValue: entry?.name ?? "")
        _kcal = State(initialValue: entry != nil ? String(format: "%.0f", entry!.kcal) : "")
        _p = State(initialValue: entry != nil ? String(format: "%.0f", entry!.p) : "0")
        _c = State(initialValue: entry != nil ? String(format: "%.0f", entry!.c) : "0")
        _f = State(initialValue: entry != nil ? String(format: "%.0f", entry!.f) : "0")
        _fiber = State(initialValue: entry != nil ? formatFiber(entry!.fiber) : "0")
    }

    var body: some View {
        NavigationStack {
            Form {
                Picker("Pasto", selection: $meal) {
                    ForEach(MEALS, id: \.self) { Text($0).tag($0) }
                }
                TextField("Nome alimento", text: $name)
                TextField("Calorie (kcal)", text: $kcal).keyboardType(.decimalPad)
                TextField("Proteine (g)", text: $p).keyboardType(.decimalPad)
                TextField("Carboidrati (g)", text: $c).keyboardType(.decimalPad)
                TextField("Grassi (g)", text: $f).keyboardType(.decimalPad)
                TextField("Fibre (g)", text: $fiber).keyboardType(.decimalPad)
            }
            .navigationTitle(entry == nil ? "Aggiungi alimento" : "Modifica alimento")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Annulla") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Salva") {
                        let cleanName = name.trimmingCharacters(in: .whitespacesAndNewlines)
                        onSave(
                            Entry(
                                id: entry?.id ?? nextEntryId(),
                                name: String((cleanName.isEmpty ? "Alimento" : cleanName).prefix(80)),
                                kcal: max(0, Double(kcal.replacingOccurrences(of: ",", with: ".")) ?? 0),
                                p: max(0, Double(p.replacingOccurrences(of: ",", with: ".")) ?? 0),
                                c: max(0, Double(c.replacingOccurrences(of: ",", with: ".")) ?? 0),
                                f: max(0, Double(f.replacingOccurrences(of: ",", with: ".")) ?? 0),
                                meal: meal,
                                fiber: max(0, Double(fiber.replacingOccurrences(of: ",", with: ".")) ?? 0)
                            )
                        )
                    }
                }
            }
        }
    }
}

struct WeightSheet: View {
    let date: String
    let initialWeight: Double
    let onSave: (Double) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var valStr: String

    init(date: String, initialWeight: Double, onSave: @escaping (Double) -> Void) {
        self.date = date
        self.initialWeight = initialWeight
        self.onSave = onSave
        _valStr = State(initialValue: String(format: "%.1f", initialWeight))
    }

    var body: some View {
        NavigationStack {
            Form {
                TextField("Peso del \(date) (kg)", text: $valStr)
                    .keyboardType(.decimalPad)
            }
            .navigationTitle("Registra peso")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Annulla") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Salva") {
                        let parsed = Double(valStr.replacingOccurrences(of: ",", with: ".")) ?? initialWeight
                        onSave(min(350.0, max(30.0, parsed)))
                    }
                }
            }
        }
    }
}

struct SettingsSheet: View {
    let cfg: Cfg
    let onSave: (Cfg) -> Void
    @Environment(\.dismiss) private var dismiss

    @State private var ghToken: String
    @State private var gistId: String
    @State private var key: String
    @State private var model: String
    @State private var visionModel: String
    @State private var url: String
    @State private var male: Bool
    @State private var age: String
    @State private var h: String
    @State private var w: String
    @State private var act: Double
    @State private var def: String
    @State private var targetProtein: String
    @State private var targetCarbs: String
    @State private var targetFat: String

    init(cfg: Cfg, onSave: @escaping (Cfg) -> Void) {
        self.cfg = cfg
        self.onSave = onSave
        _ghToken = State(initialValue: cfg.ghToken)
        _gistId = State(initialValue: cfg.gistId)
        _key = State(initialValue: cfg.key)
        _model = State(initialValue: cfg.model)
        _visionModel = State(initialValue: cfg.visionModel)
        _url = State(initialValue: cfg.url)
        _male = State(initialValue: cfg.male)
        _age = State(initialValue: "\(cfg.age)")
        _h = State(initialValue: "\(cfg.h)")
        _w = State(initialValue: String(format: "%.1f", cfg.w))
        _act = State(initialValue: cfg.act)
        _def = State(initialValue: "\(cfg.def)")
        _targetProtein = State(initialValue: "\(Int(cfg.macroTargets.p))")
        _targetCarbs = State(initialValue: "\(Int(cfg.macroTargets.c))")
        _targetFat = State(initialValue: "\(Int(cfg.macroTargets.f))")
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Sync GitHub Gist") {
                    SecureField("Token GitHub (permesso gist)", text: $ghToken)
                    TextField("Gist ID (auto-rilevato)", text: $gistId)
                }
                Section("Intelligenza Artificiale") {
                    SecureField("Token API IA (Groq / OpenAI)", text: $key)
                    TextField("Modello testo", text: $model)
                    TextField("Modello Vision (foto)", text: $visionModel)
                    TextField("Endpoint", text: $url)
                }
                Section("Profilo & Fabbisogno") {
                    Picker("Sesso", selection: $male) {
                        Text("Donna").tag(false)
                        Text("Uomo").tag(true)
                    }
                    TextField("Età", text: $age).keyboardType(.numberPad)
                    TextField("Altezza (cm)", text: $h).keyboardType(.numberPad)
                    TextField("Peso (kg)", text: $w).keyboardType(.decimalPad)
                    Picker("Attività fisica", selection: $act) {
                        ForEach(ACTIVITIES, id: \.0) { val, label in
                            Text(label).tag(val)
                        }
                    }
                    TextField("Deficit giornaliero (kcal)", text: $def).keyboardType(.numberPad)
                }
                Section("Obiettivi macronutrienti (g)") {
                    TextField("Proteine", text: $targetProtein).keyboardType(.numberPad)
                    TextField("Carboidrati", text: $targetCarbs).keyboardType(.numberPad)
                    TextField("Grassi", text: $targetFat).keyboardType(.numberPad)
                }
            }
            .navigationTitle("Impostazioni CalorAI")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Annulla") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Salva") {
                        let updatedTargets = MacroTargets(
                            p: Double(min(2000, max(0, Int(targetProtein) ?? Int(cfg.macroTargets.p)))),
                            c: Double(min(2000, max(0, Int(targetCarbs) ?? Int(cfg.macroTargets.c)))),
                            f: Double(min(2000, max(0, Int(targetFat) ?? Int(cfg.macroTargets.f))))
                        )
                        let macroTargetsChanged = updatedTargets != cfg.macroTargets
                        onSave(
                            Cfg(
                                key: key.trimmingCharacters(in: .whitespacesAndNewlines),
                                model: model.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "llama-3.3-70b-versatile" : model.trimmingCharacters(in: .whitespacesAndNewlines),
                                visionModel: visionModel.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "meta-llama/llama-4-scout-17b-16e-instruct" : visionModel.trimmingCharacters(in: .whitespacesAndNewlines),
                                url: url.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "https://api.groq.com/openai/v1/chat/completions" : url.trimmingCharacters(in: .whitespacesAndNewlines),
                                male: male,
                                age: min(120, max(10, Int(age) ?? cfg.age)),
                                h: min(250, max(100, Int(h) ?? cfg.h)),
                                w: min(350.0, max(30.0, Double(w.replacingOccurrences(of: ",", with: ".")) ?? cfg.w)),
                                act: act,
                                def: min(2500, max(0, Int(def) ?? cfg.def)),
                                ghToken: ghToken.trimmingCharacters(in: .whitespacesAndNewlines),
                                gistId: gistId.trimmingCharacters(in: .whitespacesAndNewlines),
                                profileUpdatedAt: cfg.profileUpdatedAt,
                                macroTargets: updatedTargets,
                                macroTargetsUpdatedAt: macroTargetsChanged
                                    ? Int64(Date().timeIntervalSince1970 * 1000.0)
                                    : cfg.macroTargetsUpdatedAt
                            )
                        )
                    }
                }
            }
        }
    }
}