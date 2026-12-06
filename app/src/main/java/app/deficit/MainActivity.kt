package app.deficit

import android.app.DownloadManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.Settings
import android.Manifest
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import android.graphics.Color as AndroidColor
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.core.content.FileProvider
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.io.ByteArrayOutputStream
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToLong

val Bg = Color(0xFF14181A); val Sf = Color(0xFF1D2326); val Ln = Color(0xFF2B3338)
val Tx = Color(0xFFE6E9E4); val Mt = Color(0xFF8D9A96); val Ac = Color(0xFF7FB7A4); val Wa = Color(0xFFD9A35F)

val ACTS = listOf(
    1.2 to "Sedentaria",
    1.375 to "Leggera (1–3 allenamenti a settimana)",
    1.55 to "Moderata (3–5 allenamenti)",
    1.725 to "Alta (6–7 allenamenti)"
)

const val PROMPT = """Sei un nutrizionista. Stima calorie e macronutrienti di ciò che descrive l’utente: usa i grammi indicati, altrimenti una porzione tipica. Rispondi SOLO con JSON nel formato {"items":[{"name":"...","kcal":0,"p":0,"c":0,"f":0}]}, con p, c, f in grammi e un elemento per ogni alimento."""
const val PROMPT_VISION = """Sei un nutrizionista. Analizza questa foto (piatto di cibo oppure tabella/etichetta nutrizionale). Se è un’etichetta nutrizionale, calcola i valori considerando eventuali grammi o porzioni indicati dall’utente (altrimenti per 100g o 1 porzione). Se è un piatto, stima alimenti, porzioni, calorie e macronutrienti. Rispondi SOLO con JSON nel formato {"items":[{"name":"...","kcal":0,"p":0,"c":0,"f":0}]}, con p, c, f in grammi."""
const val SYNC_FILENAME = "calorai_sync.json"
val MEALS = listOf("Colazione", "Pranzo", "Cena", "Spuntino")

data class Cfg(
    val key: String = "",
    val model: String = "llama-3.3-70b-versatile",
    val visionModel: String = "meta-llama/llama-4-scout-17b-16e-instruct",
    val url: String = "https://api.groq.com/openai/v1/chat/completions",
    val male: Boolean = false,
    val age: Int = 30,
    val h: Int = 170,
    val w: Double = 70.0,
    val act: Double = 1.375,
    val def: Int = 500,
    val ghToken: String = "",
    val gistId: String = "",
    val profileUpdatedAt: Long = 0L
)

data class Entry(val id: Long, val name: String, val kcal: Double, val p: Double, val c: Double, val f: Double, val meal: String = "Pranzo", val updatedAt: Long = System.currentTimeMillis())
data class Target(val tdee: Double, val t: Int, val clamped: Boolean)
data class SyncResult(val cfg: Cfg, val log: Map<String, List<Entry>>, val weights: Map<String, Double>, val deletedIds: Set<Long>, val statusText: String)
data class AndroidRelease(val version: String, val apkUrl: String, val releaseUrl: String)

fun nextId(offset: Int = 0): Long = System.currentTimeMillis() * 1000L + (offset % 1000)

private data class SemanticVersion(
    val major: Int,
    val minor: Int,
    val patch: Int,
    val prerelease: List<String>?
)

private val semanticVersionPattern = Regex(
    "^(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)(?:-([0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*))?(?:\\+[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*)?$"
)

private fun parseSemanticVersion(value: String, requireVPrefix: Boolean = false): SemanticVersion? {
    if (requireVPrefix && !value.startsWith("v")) return null
    val normalized = value.removePrefix("v")
    val match = semanticVersionPattern.matchEntire(normalized) ?: return null
    return SemanticVersion(
        major = match.groupValues[1].toIntOrNull() ?: return null,
        minor = match.groupValues[2].toIntOrNull() ?: return null,
        patch = match.groupValues[3].toIntOrNull() ?: return null,
        prerelease = match.groups[4]?.value?.split(".")
    )
}

private fun compareSemanticVersions(left: SemanticVersion, right: SemanticVersion): Int {
    compareValues(left.major, right.major).takeIf { it != 0 }?.let { return it }
    compareValues(left.minor, right.minor).takeIf { it != 0 }?.let { return it }
    compareValues(left.patch, right.patch).takeIf { it != 0 }?.let { return it }

    val leftPre = left.prerelease
    val rightPre = right.prerelease
    if (leftPre == null || rightPre == null) {
        return when {
            leftPre == null && rightPre == null -> 0
            leftPre == null -> 1
            else -> -1
        }
    }

    for (index in 0 until min(leftPre.size, rightPre.size)) {
        val leftIdentifier = leftPre[index]
        val rightIdentifier = rightPre[index]
        val leftNumeric = leftIdentifier.all { it in '0'..'9' }
        val rightNumeric = rightIdentifier.all { it in '0'..'9' }
        val comparison = when {
            leftNumeric && rightNumeric -> {
                val leftNumber = leftIdentifier.trimStart('0').ifEmpty { "0" }
                val rightNumber = rightIdentifier.trimStart('0').ifEmpty { "0" }
                compareValues(leftNumber.length, rightNumber.length).takeIf { it != 0 }
                    ?: leftNumber.compareTo(rightNumber)
            }
            leftNumeric -> -1
            rightNumeric -> 1
            else -> leftIdentifier.compareTo(rightIdentifier)
        }
        if (comparison != 0) return comparison
    }
    return compareValues(leftPre.size, rightPre.size)
}

fun fetchLatestAndroidRelease(includePrereleases: Boolean): AndroidRelease? = runCatching {
    val connection = URL("https://api.github.com/repos/SoSparkles/calor-ai/releases?per_page=30").openConnection() as HttpURLConnection
    connection.requestMethod = "GET"
    connection.setRequestProperty("Accept", "application/vnd.github+json")
    connection.setRequestProperty("X-GitHub-Api-Version", "2022-11-28")
    connection.setRequestProperty("User-Agent", "CalorAI-Android")
    connection.connectTimeout = 15_000
    connection.readTimeout = 15_000
    if (connection.responseCode != 200) return@runCatching null
    val releases = JSONArray(connection.inputStream.bufferedReader().use { it.readText() })
    var bestRelease: AndroidRelease? = null
    var bestVersion: SemanticVersion? = null
    for (i in 0 until releases.length()) {
        val release = releases.getJSONObject(i)
        val isPrerelease = release.optBoolean("prerelease", false)
        if (isPrerelease && !includePrereleases) continue
        val rawTag = release.optString("tag_name")
        val version = parseSemanticVersion(rawTag, requireVPrefix = true) ?: continue
        val releaseUrl = release.optString("html_url")
        if (!releaseUrl.startsWith("https://")) continue
        val assets = release.optJSONArray("assets") ?: JSONArray()
        var apkUrl = ""
        for (assetIndex in 0 until assets.length()) {
            val asset = assets.getJSONObject(assetIndex)
            if (asset.optString("name").endsWith(".apk", ignoreCase = true)) {
                apkUrl = asset.optString("browser_download_url")
                break
            }
        }
        if (!apkUrl.startsWith("https://")) continue
        if (bestVersion == null || compareSemanticVersions(version, bestVersion) > 0) {
            bestVersion = version
            bestRelease = AndroidRelease(rawTag.removePrefix("v"), apkUrl, releaseUrl)
        }
    }
    bestRelease
}.getOrNull()

fun isNewerVersion(current: String, latest: String): Boolean {
    val currentVersion = parseSemanticVersion(current) ?: return false
    val latestVersion = parseSemanticVersion(latest) ?: return false
    return compareSemanticVersions(latestVersion, currentVersion) > 0
}

fun target(c: Cfg): Target {
    val bmr = 10 * c.w + 6.25 * c.h - 5 * c.age + if (c.male) 5 else -161
    val tdee = bmr * c.act
    val floor = if (c.male) 1500 else 1200
    val raw = tdee - c.def
    return Target(tdee, max(raw, floor.toDouble()).roundToLong().toInt(), raw < floor)
}

fun n(x: Double) = String.format(Locale.ITALY, "%,d", x.roundToLong())
fun nInt(x: Int) = String.format(Locale.ITALY, "%,d", x)
fun fmtEdit(d: Double) = if (d % 1.0 == 0.0) d.roundToLong().toString() else String.format(Locale.US, "%.1f", d)

fun loadCfg(context: Context, sp: SharedPreferences): Cfg {
    val d = Cfg()
    val legacyKey = sp.getString("key", "") ?: ""
    val legacyGitHub = sp.getString("ghToken", "") ?: ""
    val secure = SecureCredentials.load(context)
    val key = secure.first.ifBlank { legacyKey }
    val githubPat = secure.second.ifBlank { legacyGitHub }
    if (legacyKey.isNotBlank() || legacyGitHub.isNotBlank()) {
        SecureCredentials.save(context, key, githubPat)
        sp.edit().remove("key").remove("ghToken").apply()
    }
    return Cfg(
        key = key,
        model = sp.getString("model", d.model) ?: d.model,
        visionModel = sp.getString("visionModel", d.visionModel) ?: d.visionModel,
        url = sp.getString("url", d.url) ?: d.url,
        male = sp.getBoolean("male", d.male),
        age = sp.getInt("age", d.age),
        h = sp.getInt("h", d.h),
        w = sp.getFloat("w", d.w.toFloat()).toDouble(),
        act = sp.getFloat("act", d.act.toFloat()).toDouble(),
        def = sp.getInt("def", d.def),
        ghToken = githubPat,
        gistId = sp.getString("gistId", d.gistId) ?: d.gistId,
        profileUpdatedAt = sp.getLong("profileUpdatedAt", d.profileUpdatedAt)
    )
}

fun saveCfg(context: Context, sp: SharedPreferences, c: Cfg) {
    sp.edit()
        .putString("model", c.model)
        .putString("visionModel", c.visionModel)
        .putString("url", c.url)
        .putBoolean("male", c.male)
        .putInt("age", c.age)
        .putInt("h", c.h)
        .putFloat("w", c.w.toFloat())
        .putFloat("act", c.act.toFloat())
        .putInt("def", c.def)
        .remove("key")
        .remove("ghToken")
        .putString("gistId", c.gistId)
        .putLong("profileUpdatedAt", c.profileUpdatedAt)
        .apply()
    SecureCredentials.save(context, c.key, c.ghToken)
}

fun loadLog(sp: SharedPreferences): Map<String, List<Entry>> = runCatching {
    val o = JSONObject(sp.getString("log", "{}") ?: "{}")
    o.keys().asSequence().associateWith { k ->
        val a = o.getJSONArray(k)
        List(a.length()) { i ->
            val e = a.getJSONObject(i)
            val rawMeal = e.optString("meal", "Pranzo")
            Entry(e.getLong("id"), e.getString("name"), e.getDouble("kcal"), e.getDouble("p"), e.getDouble("c"), e.getDouble("f"), if (rawMeal in MEALS) rawMeal else "Pranzo", e.optLong("updatedAt", 0L))
        }
    }
}.getOrDefault(emptyMap())

fun saveLog(sp: SharedPreferences, m: Map<String, List<Entry>>) {
    val o = JSONObject()
    m.forEach { (k, v) ->
        if (v.isNotEmpty()) {
            o.put(k, JSONArray(v.map { e ->
                JSONObject().put("id", e.id).put("name", e.name).put("kcal", e.kcal).put("p", e.p).put("c", e.c).put("f", e.f).put("meal", if (e.meal in MEALS) e.meal else "Pranzo").put("updatedAt", e.updatedAt)
            }))
        }
    }
    sp.edit().putString("log", o.toString()).apply()
}

fun loadDeleted(sp: SharedPreferences): Set<Long> = runCatching {
    val a = JSONArray(sp.getString("deletedIds", "[]") ?: "[]")
    (0 until a.length()).map { a.getLong(it) }.toSet()
}.getOrDefault(emptySet())

fun loadWeights(sp: SharedPreferences): Map<String, Double> = runCatching {
    val o = JSONObject(sp.getString("weights", "{}") ?: "{}")
    o.keys().asSequence().associateWith { o.getDouble(it) }
}.getOrDefault(emptyMap())

fun saveWeights(sp: SharedPreferences, weights: Map<String, Double>) {
    val o = JSONObject()
    weights.forEach { (day, value) -> o.put(day, value) }
    sp.edit().putString("weights", o.toString()).apply()
}

fun saveDeleted(sp: SharedPreferences, ids: Set<Long>) {
    val trimmed = ids.toList().takeLast(500)
    sp.edit().putString("deletedIds", JSONArray(trimmed).toString()).apply()
}

private fun httpRequest(
    urlStr: String,
    method: String,
    token: String,
    body: String? = null,
    isGitHub: Boolean = false
): Pair<Int, String> {
    val actualMethod = if (method == "PATCH") "POST" else method
    val con = (URL(urlStr).openConnection() as HttpURLConnection).apply {
        requestMethod = actualMethod
        connectTimeout = 15000
        readTimeout = 60000
        setRequestProperty("Authorization", "Bearer $token")
        if (isGitHub) {
            setRequestProperty("Accept", "application/vnd.github+json")
            setRequestProperty("X-GitHub-Api-Version", "2022-11-28")
        }
        if (method == "PATCH") {
            setRequestProperty("X-HTTP-Method-Override", "PATCH")
        }
        if (body != null) {
            doOutput = true
            setRequestProperty("Content-Type", "application/json; charset=utf-8")
        }
    }
    return try {
        if (body != null) {
            con.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
        }
        val code = con.responseCode
        val stream = if (code in 200..299) con.inputStream else con.errorStream
        val txt = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
        code to txt
    } finally {
        con.disconnect()
    }
}

private fun buildSyncPayload(cfg: Cfg, log: Map<String, List<Entry>>, weights: Map<String, Double>, deletedIds: Set<Long>): String {
    val root = JSONObject()
        .put("version", 2)
        .put("updatedAt", System.currentTimeMillis())
        .put("profileUpdatedAt", cfg.profileUpdatedAt)
        .put(
            "profile",
            JSONObject()
                .put("male", cfg.male)
                .put("age", cfg.age)
                .put("h", cfg.h)
                .put("w", cfg.w)
                .put("act", cfg.act)
                .put("def", cfg.def)
        )
    val logObj = JSONObject()
    log.forEach { (k, list) ->
        if (list.isNotEmpty()) {
            logObj.put(k, JSONArray(list.map { e ->
                JSONObject()
                    .put("id", e.id)
                    .put("name", e.name)
                    .put("kcal", e.kcal)
                    .put("p", e.p)
                    .put("c", e.c)
                    .put("f", e.f)
                    .put("meal", if (e.meal in MEALS) e.meal else "Pranzo")
                    .put("updatedAt", e.updatedAt)
            }))
        }
    }
    root.put("log", logObj)
    val weightsObj = JSONObject()
    weights.forEach { (day, value) -> weightsObj.put(day, value) }
    root.put("weights", weightsObj)
    root.put("deletedIds", JSONArray(deletedIds.toList().takeLast(500)))
    return root.toString(2)
}

suspend fun syncWithGist(
    cfg: Cfg,
    localLog: Map<String, List<Entry>>,
    localWeights: Map<String, Double>,
    localDeleted: Set<Long>
): SyncResult = withContext(Dispatchers.IO) {
    val token = cfg.ghToken.trim()
    if (token.isBlank()) error("Token GitHub mancante")

    var activeGistId = cfg.gistId.trim()
    var remoteContent: String? = null

    if (activeGistId.isNotEmpty()) {
        val (code, txt) = httpRequest("https://api.github.com/gists/$activeGistId", "GET", token, isGitHub = true)
        if (code == 200) {
            val files = JSONObject(txt).optJSONObject("files")
            remoteContent = files?.optJSONObject(SYNC_FILENAME)?.optString("content")
        } else if (code == 404) {
            activeGistId = ""
        } else {
            error("Errore Gist ($code)")
        }
    }

    if (activeGistId.isEmpty()) {
        val (listCode, listTxt) = httpRequest("https://api.github.com/gists?per_page=50", "GET", token, isGitHub = true)
        if (listCode !in 200..299) error("Token GitHub non valido ($listCode)")
        val arr = JSONArray(listTxt)
        for (i in 0 until arr.length()) {
            val g = arr.getJSONObject(i)
            val files = g.optJSONObject("files")
            if (files != null && files.has(SYNC_FILENAME)) {
                activeGistId = g.getString("id")
                val (gCode, gTxt) = httpRequest("https://api.github.com/gists/$activeGistId", "GET", token, isGitHub = true)
                if (gCode == 200) {
                    remoteContent = JSONObject(gTxt).optJSONObject("files")?.optJSONObject(SYNC_FILENAME)?.optString("content")
                }
                break
            }
        }
    }

    if (activeGistId.isEmpty()) {
        val payload = buildSyncPayload(cfg, localLog, localWeights, localDeleted)
        val createBody = JSONObject()
            .put("description", "CalorAI Sync Data")
            .put("public", false)
            .put("files", JSONObject().put(SYNC_FILENAME, JSONObject().put("content", payload)))
        val (createCode, createTxt) = httpRequest("https://api.github.com/gists", "POST", token, createBody.toString(), isGitHub = true)
        if (createCode !in 200..299) error("Creazione Gist fallita ($createCode)")
        val newId = JSONObject(createTxt).getString("id")
        return@withContext SyncResult(
            cfg = cfg.copy(gistId = newId),
            log = localLog,
            weights = localWeights,
            deletedIds = localDeleted,
            statusText = "Gist privato creato e sincronizzato"
        )
    }

    var mergedCfg = cfg.copy(gistId = activeGistId)
    val mergedDeleted = localDeleted.toMutableSet()
    val mergedWeights = localWeights.toMutableMap()
    val remoteLog = mutableMapOf<String, List<Entry>>()

    if (!remoteContent.isNullOrBlank()) {
        runCatching {
            val rJson = JSONObject(remoteContent)
            val rDel = rJson.optJSONArray("deletedIds")
            if (rDel != null) {
                for (i in 0 until rDel.length()) mergedDeleted.add(rDel.getLong(i))
            }
            val rProfTs = rJson.optLong("profileUpdatedAt", 0L)
            val rProf = rJson.optJSONObject("profile")
            if (rProf != null && rProfTs > mergedCfg.profileUpdatedAt) {
                mergedCfg = mergedCfg.copy(
                    male = rProf.optBoolean("male", mergedCfg.male),
                    age = rProf.optInt("age", mergedCfg.age),
                    h = rProf.optInt("h", mergedCfg.h),
                    w = rProf.optDouble("w", mergedCfg.w),
                    act = rProf.optDouble("act", mergedCfg.act),
                    def = rProf.optInt("def", mergedCfg.def),
                    profileUpdatedAt = rProfTs
                )
            }
            val rWeights = rJson.optJSONObject("weights")
            if (rWeights != null) {
                rWeights.keys().forEach { dayKey ->
                    if (!mergedWeights.containsKey(dayKey)) {
                        mergedWeights[dayKey] = rWeights.getDouble(dayKey)
                    }
                }
            }
            val rLogObj = rJson.optJSONObject("log")
            if (rLogObj != null) {
                rLogObj.keys().forEach { dayKey ->
                    val arr = rLogObj.getJSONArray(dayKey)
                    remoteLog[dayKey] = List(arr.length()) { i ->
                        val e = arr.getJSONObject(i)
                        val rawMeal = e.optString("meal", "Pranzo")
                        Entry(e.getLong("id"), e.getString("name"), e.getDouble("kcal"), e.getDouble("p"), e.getDouble("c"), e.getDouble("f"), if (rawMeal in MEALS) rawMeal else "Pranzo", e.optLong("updatedAt", 0L))
                    }
                }
            }
        }
    }

    val allDays = localLog.keys + remoteLog.keys
    val mergedLog = mutableMapOf<String, List<Entry>>()
    allDays.forEach { dayKey ->
        val byId = LinkedHashMap<Long, Entry>()
        remoteLog[dayKey].orEmpty().forEach { if (it.id !in mergedDeleted) byId[it.id] = it }
        localLog[dayKey].orEmpty().forEach { localEntry ->
            if (localEntry.id !in mergedDeleted) {
                val existing = byId[localEntry.id]
                if (existing == null || localEntry.updatedAt >= existing.updatedAt) byId[localEntry.id] = localEntry
            }
        }
        if (byId.isNotEmpty()) {
            mergedLog[dayKey] = byId.values.toList()
        }
    }

    val finalPayload = buildSyncPayload(mergedCfg, mergedLog, mergedWeights, mergedDeleted)
    val patchBody = JSONObject()
        .put("files", JSONObject().put(SYNC_FILENAME, JSONObject().put("content", finalPayload)))
    val (patchCode, _) = httpRequest("https://api.github.com/gists/$activeGistId", "PATCH", token, patchBody.toString(), isGitHub = true)
    if (patchCode !in 200..299) error("Aggiornamento Gist fallito ($patchCode)")

    SyncResult(
        cfg = mergedCfg,
        log = mergedLog,
        weights = mergedWeights,
        deletedIds = mergedDeleted.toList().takeLast(500).toSet(),
        statusText = "Sincronizzato con GitHub Gist"
    )
}

suspend fun estimate(cfg: Cfg, text: String, meal: String = "Pranzo"): List<Entry> = withContext(Dispatchers.IO) {
    if (cfg.key.isBlank()) error("Inserisci il token IA nelle impostazioni.")
    if (cfg.model.isBlank()) error("Inserisci il modello nelle impostazioni.")
    if (cfg.url.isBlank()) error("Inserisci l'endpoint nelle impostazioni.")

    val endpoint = cfg.url.trim().trimEnd('/').let {
        if (it.endsWith("/chat/completions")) it else "$it/chat/completions"
    }
    val messages = JSONArray()
        .put(JSONObject().put("role", "system").put("content", PROMPT))
        .put(JSONObject().put("role", "user").put("content", text))

    fun buildBody(useJsonFormat: Boolean) = JSONObject()
        .put("model", cfg.model.trim())
        .put("temperature", 0.2)
        .apply { if (useJsonFormat) put("response_format", JSONObject().put("type", "json_object")) }
        .put("messages", messages)

    var (code, txt) = httpRequest(endpoint, "POST", cfg.key.trim(), buildBody(true).toString())
    if (code == 400 && txt.contains("response_format", ignoreCase = true)) {
        val retry = httpRequest(endpoint, "POST", cfg.key.trim(), buildBody(false).toString())
        code = retry.first
        txt = retry.second
    }

    if (code !in 200..299) {
        val errMsg = runCatching {
            JSONObject(txt).getJSONObject("error").getString("message")
        }.getOrDefault(txt.take(160))
        error("Errore $code${if (errMsg.isNotBlank()) ": $errMsg" else ""}")
    }

    val rawContent = JSONObject(txt)
        .getJSONArray("choices")
        .getJSONObject(0)
        .getJSONObject("message")
        .getString("content")

    val start = rawContent.indexOf('{')
    val end = rawContent.lastIndexOf('}')
    if (start == -1 || end <= start) error("Risposta non valida dal modello. Riprova.")

    val parsed = JSONObject(rawContent.substring(start, end + 1))
    val items = when {
        parsed.has("items") -> parsed.getJSONArray("items")
        parsed.has("kcal") -> JSONArray().put(parsed)
        else -> error("Formato risposta non riconosciuto. Riprova.")
    }
    if (items.length() == 0) error("Nessun alimento riconosciuto. Riprova.")

    List(items.length()) { i ->
        val o = items.getJSONObject(i)
        Entry(
            id = nextId(i),
            name = o.optString("name", "Alimento").trim().ifBlank { "Alimento" }.take(80),
            kcal = max(0.0, o.optDouble("kcal", 0.0)),
            p = max(0.0, o.optDouble("p", 0.0)),
            c = max(0.0, o.optDouble("c", 0.0)),
            f = max(0.0, o.optDouble("f", 0.0)),
            meal = if (meal in MEALS) meal else "Pranzo"
        )
    }
}

fun bitmapToDataUrl(bitmap: Bitmap): String {
    val maxDim = 1024
    val scale = min(1.0f, maxDim.toFloat() / max(bitmap.width, bitmap.height).toFloat())
    val resized = if (scale < 1.0f) {
        Bitmap.createScaledBitmap(bitmap, (bitmap.width * scale).toInt().coerceAtLeast(1), (bitmap.height * scale).toInt().coerceAtLeast(1), true)
    } else bitmap
    val stream = ByteArrayOutputStream()
    resized.compress(Bitmap.CompressFormat.JPEG, 82, stream)
    val encoded = Base64.encodeToString(stream.toByteArray(), Base64.NO_WRAP)
    return "data:image/jpeg;base64,$encoded"
}

suspend fun estimateImage(cfg: Cfg, bitmap: Bitmap, note: String, meal: String): List<Entry> = withContext(Dispatchers.IO) {
    if (cfg.key.isBlank()) error("Inserisci il token IA nelle impostazioni.")
    if (cfg.url.isBlank()) error("Inserisci l'endpoint nelle impostazioni.")
    val activeModel = cfg.visionModel.trim().ifBlank { cfg.model.trim().ifBlank { "meta-llama/llama-4-scout-17b-16e-instruct" } }
    val endpoint = cfg.url.trim().trimEnd('/').let { if (it.endsWith("/chat/completions")) it else "$it/chat/completions" }
    val userText = note.trim().ifBlank { "Analizza questo piatto o questa etichetta nutrizionale." }
    val messages = JSONArray()
        .put(JSONObject().put("role", "system").put("content", PROMPT_VISION))
        .put(JSONObject().put("role", "user").put("content", JSONArray()
            .put(JSONObject().put("type", "text").put("text", userText))
            .put(JSONObject().put("type", "image_url").put("image_url", JSONObject().put("url", bitmapToDataUrl(bitmap))))))
    val body = JSONObject()
        .put("model", activeModel)
        .put("temperature", 0.2)
        .put("response_format", JSONObject().put("type", "json_object"))
        .put("messages", messages)
    var (code, txt) = httpRequest(endpoint, "POST", cfg.key.trim(), body.toString())
    if (code == 400 && txt.contains("response_format", ignoreCase = true)) {
        val retryBody = JSONObject(body.toString()).apply { remove("response_format") }
        val retry = httpRequest(endpoint, "POST", cfg.key.trim(), retryBody.toString())
        code = retry.first
        txt = retry.second
    }
    if (code !in 200..299) {
        val errMsg = runCatching { JSONObject(txt).getJSONObject("error").getString("message") }.getOrDefault(txt.take(160))
        error("Errore $code${if (errMsg.isNotBlank()) ": $errMsg" else ""}")
    }
    val rawContent = JSONObject(txt).getJSONArray("choices").getJSONObject(0).getJSONObject("message").getString("content")
    val start = rawContent.indexOf('{')
    val end = rawContent.lastIndexOf('}')
    if (start == -1 || end <= start) error("Risposta non valida dal modello. Riprova.")
    val parsed = JSONObject(rawContent.substring(start, end + 1))
    val items = when {
        parsed.has("items") -> parsed.getJSONArray("items")
        parsed.has("kcal") -> JSONArray().put(parsed)
        else -> error("Formato risposta non riconosciuto. Riprova.")
    }
    List(items.length()) { i ->
        val o = items.getJSONObject(i)
        Entry(nextId(i), o.optString("name", "Alimento").trim().ifBlank { "Alimento" }.take(80), max(0.0, o.optDouble("kcal", 0.0)), max(0.0, o.optDouble("p", 0.0)), max(0.0, o.optDouble("c", 0.0)), max(0.0, o.optDouble("f", 0.0)), if (meal in MEALS) meal else "Pranzo")
    }
}

class MainActivity : ComponentActivity() {
    private var pendingUpdateId: Long = -1L

    private val downloadReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L)
            if (id != pendingUpdateId) return
            val manager = getSystemService(DOWNLOAD_SERVICE) as DownloadManager
            val query = DownloadManager.Query().setFilterById(id)
            val cursor = manager.query(query)
            if (!cursor.moveToFirst()) {
                cursor.close()
                return
            }
            val status = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))
            val localUri = cursor.getString(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_LOCAL_URI))
            cursor.close()
            if (status != DownloadManager.STATUS_SUCCESSFUL) return

            val apkFile = java.io.File(Uri.parse(localUri).path ?: return)
            val uri = FileProvider.getUriForFile(context, "app.deficit.fileprovider", apkFile)
            val install = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            if (packageManager.resolveActivity(install, PackageManager.MATCH_DEFAULT_ONLY) != null) {
                startActivity(install)
            }
        }
    }

    fun downloadUpdate(release: AndroidRelease) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {
            val settingsIntent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES).apply {
                data = Uri.parse("package:$packageName")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (settingsIntent.resolveActivity(packageManager) != null) {
                startActivity(settingsIntent)
            }
            return
        }

        val manager = getSystemService(DOWNLOAD_SERVICE) as DownloadManager
        val request = DownloadManager.Request(Uri.parse(release.apkUrl)).apply {
            setTitle("Aggiornamento CalorAI")
            setDescription("Download versione ${release.version}")
            setMimeType("application/vnd.android.package-archive")
            setAllowedOverMetered(true)
            setAllowedOverRoaming(false)
            setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
            setDestinationInExternalFilesDir(this@MainActivity, Environment.DIRECTORY_DOWNLOADS, "CalorAI-${release.version}.apk")
        }
        pendingUpdateId = manager.enqueue(request)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        val isNight = (resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK) == android.content.res.Configuration.UI_MODE_NIGHT_YES
        enableEdgeToEdge(
            statusBarStyle = if (isNight) SystemBarStyle.dark(AndroidColor.TRANSPARENT) else SystemBarStyle.light(AndroidColor.TRANSPARENT, AndroidColor.TRANSPARENT),
            navigationBarStyle = if (isNight) SystemBarStyle.dark(AndroidColor.TRANSPARENT) else SystemBarStyle.light(AndroidColor.TRANSPARENT, AndroidColor.TRANSPARENT)
        )
        super.onCreate(savedInstanceState)
        val sp = getSharedPreferences("cd", MODE_PRIVATE)
        setContent {
            val darkTheme = isSystemInDarkTheme()
            val colorScheme = if (darkTheme) {
                darkColorScheme(
                    primary = Ac,
                    onPrimary = Color(0xFF0F1A16),
                    background = Bg,
                    onBackground = Tx,
                    surface = Sf,
                    onSurface = Tx,
                    surfaceVariant = Sf,
                    onSurfaceVariant = Mt,
                    outline = Ln
                )
            } else {
                lightColorScheme(
                    primary = Ac,
                    onPrimary = Color(0xFF0F1A16),
                    background = Color(0xFFF7FAF8),
                    onBackground = Color(0xFF171C1A),
                    surface = Color(0xFFFFFFFF),
                    onSurface = Color(0xFF171C1A),
                    surfaceVariant = Color(0xFFE8EFEB),
                    onSurfaceVariant = Color(0xFF52605A),
                    outline = Color(0xFFCDD7D2)
                )
            }
            MaterialTheme(colorScheme = colorScheme) { App(sp) }
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(downloadReceiver, IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE), RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("DEPRECATION")
            registerReceiver(downloadReceiver, IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE))
        }
    }

    override fun onDestroy() {
        unregisterReceiver(downloadReceiver)
        super.onDestroy()
    }
}

@Composable
fun App(sp: SharedPreferences) {
    val context = LocalContext.current
    var cfg by remember { mutableStateOf(loadCfg(context, sp)) }
    var log by remember { mutableStateOf(loadLog(sp)) }
    var deletedIds by remember { mutableStateOf(loadDeleted(sp)) }
    var weights by remember { mutableStateOf(loadWeights(sp)) }
    var selectedMeal by remember { mutableStateOf("Pranzo") }
    var day by remember { mutableStateOf(LocalDate.now()) }
    var q by remember { mutableStateOf("") }
    var msg by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var syncing by remember { mutableStateOf(false) }
    var dlg by remember { mutableStateOf(!sp.contains("model")) }
    var editEntry by remember { mutableStateOf<Entry?>(null) }
    var addManual by remember { mutableStateOf(false) }
    var availableUpdate by remember { mutableStateOf<AndroidRelease?>(null) }
    var weightDialog by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val focus = LocalFocusManager.current
    var syncJob by remember { mutableStateOf<Job?>(null) }
    val k = day.toString()
    val list = log[k].orEmpty()

    fun triggerSync(
        currentCfg: Cfg = cfg,
        currentLog: Map<String, List<Entry>> = log,
        currentWeights: Map<String, Double> = weights,
        currentDeleted: Set<Long> = deletedIds,
        showToastMsg: Boolean = false
    ) {
        if (currentCfg.ghToken.isBlank()) return
        syncJob?.cancel()
        syncJob = scope.launch {
            if (!showToastMsg) delay(4000)
            if (syncing) return@launch
            syncing = true
            try {
                val res = syncWithGist(currentCfg, currentLog, currentWeights, currentDeleted)
                cfg = res.cfg; saveCfg(context, sp, res.cfg)
                log = res.log; saveLog(sp, res.log)
                weights = res.weights; saveWeights(sp, res.weights)
                deletedIds = res.deletedIds; saveDeleted(sp, res.deletedIds)
                if (showToastMsg) msg = res.statusText
            } catch (e: Exception) {
                if (showToastMsg) msg = "Sync: ${e.message ?: "errore di rete"}"
            }
            syncing = false
        }
    }

    fun submitImage(bitmap: Bitmap) {
        if (busy) return
        busy = true
        msg = "Analisi foto con IA ($selectedMeal)…"
        val targetDayKey = k
        scope.launch {
            try {
                val added = estimateImage(cfg, bitmap, q, selectedMeal)
                val updatedLog = log + (targetDayKey to (log[targetDayKey].orEmpty() + added))
                log = updatedLog
                saveLog(sp, updatedLog)
                q = ""
                msg = ""
                triggerSync(currentLog = updatedLog)
            } catch (e: Exception) {
                msg = e.message ?: "Errore analisi foto."
            }
            busy = false
        }
    }

    val cameraLauncher = rememberLauncherForActivityResult(ActivityResultContracts.TakePicturePreview()) { bitmap ->
        if (bitmap != null) submitImage(bitmap)
    }
    val galleryLauncher = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            runCatching {
                context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it) }
            }.getOrNull()?.let { submitImage(it) }
        }
    }
    val cameraPermissionLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) cameraLauncher.launch(null)
        else msg = "Permesso fotocamera negato."
    }

    LaunchedEffect(Unit) {
        if (cfg.ghToken.isNotBlank()) {
            triggerSync(showToastMsg = false)
        }
        val currentVersion = context.packageManager.getPackageInfo(context.packageName, 0).versionName ?: "0"
        val release = withContext(Dispatchers.IO) {
            fetchLatestAndroidRelease(includePrereleases = currentVersion.contains("-"))
        }
        if (release != null && isNewerVersion(currentVersion, release.version) &&
            sp.getString("lastSeenUpdateVersion", "") != release.version) {
            availableUpdate = release
        }
    }

    val t = target(cfg)
    val mealList = list.filter { (it.meal.ifBlank { "Pranzo" } in MEALS) && it.meal.ifBlank { "Pranzo" } == selectedMeal }
    val kcal = list.sumOf { it.kcal }
    val kcalRounded = kcal.roundToLong().toInt()
    val rem = t.t - kcalRounded
    val over = rem < 0

    fun submitEstimate() {
        val query = q.trim()
        if (query.isBlank() || busy) return
        focus.clearFocus()
        busy = true
        msg = "Sto stimando…"
        val targetDayKey = k
        scope.launch {
            try {
                val added = estimate(cfg, query, selectedMeal)
                val updatedLog = log + (targetDayKey to (log[targetDayKey].orEmpty() + added))
                log = updatedLog
                saveLog(sp, updatedLog)
                q = ""
                msg = ""
                triggerSync(currentLog = updatedLog)
            } catch (e: Exception) {
                msg = e.message ?: "Connessione non riuscita."
            }
            busy = false
        }
    }

    Column(
        Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .systemBarsPadding()
            .padding(horizontal = 18.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            TextButton({ day = day.minusDays(1); if (!busy) msg = "" }) { Text("‹", fontSize = 22.sp) }
            TextButton({ day = LocalDate.now(); if (!busy) msg = "" }, Modifier.weight(1f)) {
                val label = if (day == LocalDate.now()) "Oggi"
                else day.format(DateTimeFormatter.ofPattern("EEE d MMM", Locale.ITALIAN))
                    .replaceFirstChar { it.titlecase(Locale.ITALIAN) }
                Text(label, color = MaterialTheme.colorScheme.onBackground, fontSize = 17.sp)
            }
            TextButton({ day = day.plusDays(1); if (!busy) msg = "" }) { Text("›", fontSize = 22.sp) }
            if (cfg.ghToken.isNotBlank()) {
                TextButton(
                    enabled = !syncing,
                    onClick = { triggerSync(showToastMsg = true) },
                    contentPadding = PaddingValues(horizontal = 8.dp)
                ) {
                    Text(if (syncing) "…" else "↻", fontSize = 18.sp, color = Ac)
                }
            }
            FilledTonalButton(onClick = { weightDialog = true }) { Text("Peso") }
            FilledTonalButton(
                onClick = { dlg = true },
                shape = MaterialTheme.shapes.large,
                contentPadding = PaddingValues(horizontal = 14.dp, vertical = 10.dp)
            ) { Text("Impostazioni") }
        }

        val ringTrackColor = MaterialTheme.colorScheme.surfaceVariant
        val ringProgressColor = if (over) Wa else Ac
        Box(Modifier.padding(top = 12.dp).size(220.dp), contentAlignment = Alignment.Center) {
            Canvas(Modifier.fillMaxSize()) {
                val w = 14.dp.toPx()
                val s = Size(size.width - w, size.height - w)
                val tl = Offset(w / 2, w / 2)
                drawArc(ringTrackColor, 0f, 360f, false, tl, s, style = Stroke(w))
                val progress = if (t.t > 0) min(kcal / t.t, 1.0).toFloat() else 0f
                drawArc(ringProgressColor, -90f, 360f * progress, false, tl, s, style = Stroke(w, cap = StrokeCap.Round))
            }
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text(
                    nInt(abs(rem)),
                    fontSize = if (abs(rem) >= 1000) 34.sp else 42.sp,
                    fontFamily = FontFamily.Serif,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.onBackground,
                    maxLines = 1
                )
                Text(if (over) "kcal oltre l’obiettivo" else "kcal rimaste", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp)
            }
        }

        Text(
            "Obiettivo ${nInt(t.t)} kcal · mantenimento ${n(t.tdee)}" + if (t.clamped) " · limitato al minimo" else "",
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            fontSize = 13.sp,
            textAlign = TextAlign.Center,
            modifier = Modifier.padding(vertical = 8.dp)
        )

        Row(Modifier.fillMaxWidth().padding(bottom = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf("Proteine" to list.sumOf { it.p }, "Carboidrati" to list.sumOf { it.c }, "Grassi" to list.sumOf { it.f }).forEach { (l, v) ->
                Surface(
                    Modifier.weight(1f),
                    color = MaterialTheme.colorScheme.surface,
                    shape = MaterialTheme.shapes.medium,
                    tonalElevation = 2.dp
                ) {
                    Column(Modifier.padding(10.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Text("${n(v)} g", fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurface)
                        Text(l, color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp)
                    }
                }
            }
        }

        Row(
            Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(bottom = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            MEALS.forEach { meal ->
                FilterChip(
                    selectedMeal == meal,
                    { selectedMeal = meal },
                    { Text(meal, fontSize = 12.sp) }
                )
            }
        }

        Column(
            Modifier.fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Field(
                l = "Cosa hai mangiato?",
                v = q,
                on = { q = it; if (!busy && msg.isNotEmpty()) msg = "" },
                mod = Modifier.fillMaxWidth(),
                ime = ImeAction.Send,
                onDone = { submitEstimate() }
            )
            Row(
                Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                OutlinedButton(
                    enabled = !busy,
                    onClick = { galleryLauncher.launch("image/*") },
                    shape = MaterialTheme.shapes.large,
                    contentPadding = PaddingValues(horizontal = 12.dp)
                ) { Text("Foto") }
                OutlinedButton(
                    enabled = !busy,
                    onClick = {
                        if (context is MainActivity && context.checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                            cameraLauncher.launch(null)
                        } else {
                            cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
                        }
                    },
                    shape = MaterialTheme.shapes.large,
                    contentPadding = PaddingValues(horizontal = 12.dp)
                ) { Text("📷") }
                Button(
                    enabled = !busy,
                    onClick = { submitEstimate() },
                    shape = MaterialTheme.shapes.large,
                    contentPadding = PaddingValues(horizontal = 18.dp, vertical = 12.dp)
                ) { Text("Stima") }
                OutlinedButton(
                    enabled = !busy,
                    onClick = { addManual = true },
                    shape = MaterialTheme.shapes.large,
                    contentPadding = PaddingValues(horizontal = 12.dp)
                ) { Text("+") }
            }
        }

        if (msg.isNotEmpty()) {
            Text(
                msg,
                color = if (busy || msg.startsWith("Gist") || msg.startsWith("Sincronizzato")) Ac else Wa,
                fontSize = 13.sp,
                modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp)
            )
        } else {
            Spacer(Modifier.height(8.dp))
        }

        LazyColumn(Modifier.weight(1f)) {
            if (mealList.isEmpty()) {
                item {
                    Text(
                        "Ancora niente. Descrivi cosa hai mangiato oppure premi + per aggiungere manualmente.",
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(20.dp)
                    )
                }
            }
            items(mealList, key = { it.id }) { e ->
                Row(
                    Modifier
                        .fillMaxWidth()
                        .clickable { editEntry = e }
                        .padding(vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(Modifier.weight(1f).padding(end = 8.dp)) {
                        Text(e.name, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        Text("P ${n(e.p)} · C ${n(e.c)} · G ${n(e.f)}", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp)
                    }
                    Text("${n(e.kcal)} kcal", fontWeight = FontWeight.SemiBold)
                    TextButton({
                        val updatedLog = log + (k to list.filter { it.id != e.id })
                        val updatedDel = deletedIds + e.id
                        log = updatedLog; saveLog(sp, updatedLog)
                        deletedIds = updatedDel; saveDeleted(sp, updatedDel)
                        triggerSync(currentLog = updatedLog, currentDeleted = updatedDel)
                    }) { Text("Elimina", color = MaterialTheme.colorScheme.onSurfaceVariant) }
                }
                HorizontalDivider(color = Ln)
            }
        }
    }

    availableUpdate?.let { release ->
        AlertDialog(
            onDismissRequest = { availableUpdate = null },
            title = { Text("Aggiornamento disponibile") },
            text = { Text("È disponibile CalorAI ${release.version}. Vuoi scaricarlo e installarlo?") },
            confirmButton = {
                TextButton(onClick = {
                    if (context is MainActivity) {
                        context.downloadUpdate(release)
                    } else {
                        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(release.releaseUrl)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    }
                    sp.edit().putString("lastSeenUpdateVersion", release.version).apply()
                    availableUpdate = null
                }) { Text("Aggiorna") }
            },
            dismissButton = { TextButton(onClick = {
                sp.edit().putString("lastSeenUpdateVersion", release.version).apply()
                availableUpdate = null
            }) { Text("Più tardi") } }
        )
    }

    if (weightDialog) {
        var weightText by remember { mutableStateOf(fmtEdit(weights[k] ?: cfg.w)) }
        AlertDialog(
            onDismissRequest = { weightDialog = false },
            title = { Text("Peso del $k") },
            text = { Field("Peso (kg)", weightText, { weightText = it }, num = true, ime = ImeAction.Done) },
            confirmButton = {
                TextButton(onClick = {
                    val value = weightText.replace(',', '.').toDoubleOrNull()
                    if (value != null) {
                        val updatedWeights = weights + (k to value.coerceIn(30.0, 350.0))
                        weights = updatedWeights
                        saveWeights(sp, updatedWeights)
                        if (k == LocalDate.now().toString()) {
                            val updatedCfg = cfg.copy(w = value.coerceIn(30.0, 350.0), profileUpdatedAt = System.currentTimeMillis())
                            cfg = updatedCfg
                            saveCfg(context, sp, updatedCfg)
                        }
                        triggerSync(currentWeights = updatedWeights)
                    }
                    weightDialog = false
                }) { Text("Salva") }
            },
            dismissButton = { TextButton(onClick = { weightDialog = false }) { Text("Annulla") } }
        )
    }

    if (dlg) {
        SettingsDialog(
            c = cfg,
            onSave = { newCfg ->
                val withTs = newCfg.copy(profileUpdatedAt = System.currentTimeMillis())
                cfg = withTs
                saveCfg(context, sp, withTs)
                dlg = false
                if (withTs.ghToken.isNotBlank()) {
                    triggerSync(currentCfg = withTs, showToastMsg = true)
                }
            },
            onClose = { dlg = false }
        )
    }

    editEntry?.let { targetEntry ->
        EntryDialog(
            initial = targetEntry,
            defaultMeal = selectedMeal,
            onSave = { updated ->
                val updatedLog = log + (k to list.map { if (it.id == updated.id) updated else it })
                log = updatedLog
                saveLog(sp, updatedLog)
                editEntry = null
                triggerSync(currentLog = updatedLog)
            },
            onClose = { editEntry = null }
        )
    }

    if (addManual) {
        EntryDialog(
            initial = null,
            defaultMeal = selectedMeal,
            onSave = { created ->
                val updatedLog = log + (k to (list + created))
                log = updatedLog
                saveLog(sp, updatedLog)
                addManual = false
                triggerSync(currentLog = updatedLog)
            },
            onClose = { addManual = false }
        )
    }
}

@Composable
fun Field(
    l: String,
    v: String,
    on: (String) -> Unit,
    num: Boolean = false,
    pw: Boolean = false,
    mod: Modifier = Modifier.fillMaxWidth(),
    ime: ImeAction = ImeAction.Next,
    onDone: (() -> Unit)? = null,
    trailing: (@Composable () -> Unit)? = null
) = OutlinedTextField(
    value = v,
    onValueChange = on,
    modifier = mod,
    label = { Text(l) },
    singleLine = true,
    trailingIcon = trailing,
    visualTransformation = if (pw) PasswordVisualTransformation() else VisualTransformation.None,
    colors = OutlinedTextFieldDefaults.colors(
        focusedTextColor = MaterialTheme.colorScheme.onSurface,
        unfocusedTextColor = MaterialTheme.colorScheme.onSurface,
        focusedContainerColor = MaterialTheme.colorScheme.surface,
        unfocusedContainerColor = MaterialTheme.colorScheme.surface,
        focusedLabelColor = MaterialTheme.colorScheme.primary,
        unfocusedLabelColor = MaterialTheme.colorScheme.onSurfaceVariant,
        focusedBorderColor = MaterialTheme.colorScheme.primary,
        unfocusedBorderColor = MaterialTheme.colorScheme.outline,
        cursorColor = MaterialTheme.colorScheme.primary
    ),
    keyboardOptions = KeyboardOptions(
        keyboardType = if (num) KeyboardType.Decimal else KeyboardType.Text,
        imeAction = ime
    ),
    keyboardActions = KeyboardActions(
        onDone = { onDone?.invoke() },
        onSend = { onDone?.invoke() }
    )
)

@Composable
fun EntryDialog(initial: Entry?, defaultMeal: String = "Pranzo", onSave: (Entry) -> Unit, onClose: () -> Unit) {
    var name by remember { mutableStateOf(initial?.name ?: "") }
    var kcal by remember { mutableStateOf(initial?.let { fmtEdit(it.kcal) } ?: "") }
    var p by remember { mutableStateOf(initial?.let { fmtEdit(it.p) } ?: "0") }
    var c by remember { mutableStateOf(initial?.let { fmtEdit(it.c) } ?: "0") }
    var f by remember { mutableStateOf(initial?.let { fmtEdit(it.f) } ?: "0") }
    var meal by remember { mutableStateOf(initial?.meal?.takeIf { it in MEALS } ?: defaultMeal) }

    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(if (initial == null) "Aggiungi alimento" else "Modifica alimento") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    MEALS.forEach { option ->
                        FilterChip(meal == option, { meal = option }, { Text(option, fontSize = 12.sp) })
                    }
                }
                Field("Nome alimento", name, { name = it })
                Field("Calorie (kcal)", kcal, { kcal = it }, num = true)
                Field("Proteine (g)", p, { p = it }, num = true)
                Field("Carboidrati (g)", c, { c = it }, num = true)
                Field("Grassi (g)", f, { f = it }, num = true, ime = ImeAction.Done)
            }
        },
        confirmButton = {
            TextButton({
                onSave(
                    Entry(
                        id = initial?.id ?: nextId(),
                        name = name.trim().ifBlank { "Alimento" }.take(80),
                        kcal = max(0.0, kcal.replace(',', '.').toDoubleOrNull() ?: 0.0),
                        p = max(0.0, p.replace(',', '.').toDoubleOrNull() ?: 0.0),
                        c = max(0.0, c.replace(',', '.').toDoubleOrNull() ?: 0.0),
                        f = max(0.0, f.replace(',', '.').toDoubleOrNull() ?: 0.0),
                        meal = meal
                    )
                )
            }) { Text("Salva") }
        },
        dismissButton = { TextButton(onClose) { Text("Annulla") } }
    )
}

@Composable
fun SettingsDialog(c: Cfg, onSave: (Cfg) -> Unit, onClose: () -> Unit) {
    var key by remember { mutableStateOf(c.key) }
    var showKey by remember { mutableStateOf(false) }
    var model by remember { mutableStateOf(c.model) }
    var visionModel by remember { mutableStateOf(c.visionModel) }
    var url by remember { mutableStateOf(c.url) }
    var male by remember { mutableStateOf(c.male) }
    var age by remember { mutableStateOf(c.age.toString()) }
    var h by remember { mutableStateOf(c.h.toString()) }
    var w by remember { mutableStateOf(fmtEdit(c.w)) }
    var act by remember { mutableStateOf(c.act) }
    var def by remember { mutableStateOf(c.def.toString()) }
    var ghToken by remember { mutableStateOf(c.ghToken) }
    var showGh by remember { mutableStateOf(false) }
    var gistId by remember { mutableStateOf(c.gistId) }
    val clipboard = LocalClipboardManager.current

    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("Impostazioni CalorAI") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Intelligenza Artificiale", color = Ac, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                Field(
                    l = "Token API IA",
                    v = key,
                    on = { key = it },
                    pw = !showKey,
                    trailing = {
                        TextButton({ showKey = !showKey }) {
                            Text(if (showKey) "Nascondi" else "Mostra", fontSize = 12.sp)
                        }
                    }
                )
                Field("Modello", model, { model = it })
                Field("Modello Vision (foto)", visionModel, { visionModel = it })
                Field("Endpoint (compatibile OpenAI)", url, { url = it })

                HorizontalDivider(color = Ln, modifier = Modifier.padding(vertical = 4.dp))
                Text("Sync Web (GitHub Gist privato)", color = Ac, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                Field(
                    l = "Token GitHub (permesso gist)",
                    v = ghToken,
                    on = { ghToken = it },
                    pw = !showGh,
                    trailing = {
                        TextButton({ showGh = !showGh }) {
                            Text(if (showGh) "Nascondi" else "Mostra", fontSize = 12.sp)
                        }
                    }
                )
                Field(
                    l = "Gist ID (opzionale, auto-rilevato)",
                    v = gistId,
                    on = { gistId = it },
                    trailing = if (gistId.isNotBlank()) {
                        {
                            TextButton({ clipboard.setText(AnnotatedString(gistId.trim())) }) {
                                Text("Copia", fontSize = 12.sp)
                            }
                        }
                    } else null
                )

                HorizontalDivider(color = Ln, modifier = Modifier.padding(vertical = 4.dp))
                Text("Profilo & Fabbisogno", color = Ac, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(!male, { male = false }, { Text("Donna") })
                    FilterChip(male, { male = true }, { Text("Uomo") })
                }
                Field("Età", age, { age = it }, num = true)
                Field("Altezza (cm)", h, { h = it }, num = true)
                Field("Peso (kg)", w, { w = it }, num = true)
                ACTS.forEach { (v, l) ->
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .clickable { act = v },
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        RadioButton(act == v, { act = v })
                        Text(l, fontSize = 14.sp)
                    }
                }
                Field("Deficit giornaliero (kcal)", def, { def = it }, num = true, ime = ImeAction.Done)
                Text(
                    "Obiettivo minimo: 1.200 kcal (donna) o 1.500 kcal (uomo). Le stime IA sono approssimative.",
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    fontSize = 12.sp
                )
            }
        },
        confirmButton = {
            TextButton({
                onSave(
                    Cfg(
                        key = key.trim(),
                        model = model.trim().ifBlank { "llama-3.3-70b-versatile" },
                        visionModel = visionModel.trim().ifBlank { "meta-llama/llama-4-scout-17b-16e-instruct" },
                        url = url.trim().ifBlank { "https://api.groq.com/openai/v1/chat/completions" },
                        male = male,
                        age = (age.toIntOrNull() ?: c.age).coerceIn(10, 120),
                        h = (h.toIntOrNull() ?: c.h).coerceIn(100, 250),
                        w = (w.replace(',', '.').toDoubleOrNull() ?: c.w).coerceIn(30.0, 350.0),
                        act = act,
                        def = (def.toIntOrNull() ?: c.def).coerceIn(0, 2500),
                        ghToken = ghToken.trim(),
                        gistId = gistId.trim(),
                        profileUpdatedAt = c.profileUpdatedAt
                    )
                )
            }) { Text("Salva") }
        },
        dismissButton = { TextButton(onClose) { Text("Annulla") } }
    )
}