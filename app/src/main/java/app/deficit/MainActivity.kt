package app.deficit

import android.content.SharedPreferences
import android.graphics.Color as AndroidColor
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalFocusManager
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
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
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

data class Cfg(
    val key: String = "",
    val model: String = "llama-3.3-70b-versatile",
    val url: String = "[https://api.groq.com/openai/v1/chat/completions](https://api.groq.com/openai/v1/chat/completions)",
    val male: Boolean = false,
    val age: Int = 30,
    val h: Int = 170,
    val w: Double = 70.0,
    val act: Double = 1.375,
    val def: Int = 500
)

data class Entry(val id: Long, val name: String, val kcal: Double, val p: Double, val c: Double, val f: Double)
data class Target(val tdee: Double, val t: Int, val clamped: Boolean)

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

fun loadCfg(sp: SharedPreferences): Cfg {
    val d = Cfg()
    return Cfg(
        sp.getString("key", d.key) ?: d.key,
        sp.getString("model", d.model) ?: d.model,
        sp.getString("url", d.url) ?: d.url,
        sp.getBoolean("male", d.male),
        sp.getInt("age", d.age),
        sp.getInt("h", d.h),
        sp.getFloat("w", d.w.toFloat()).toDouble(),
        sp.getFloat("act", d.act.toFloat()).toDouble(),
        sp.getInt("def", d.def)
    )
}

fun saveCfg(sp: SharedPreferences, c: Cfg) = sp.edit()
    .putString("key", c.key).putString("model", c.model).putString("url", c.url).putBoolean("male", c.male)
    .putInt("age", c.age).putInt("h", c.h).putFloat("w", c.w.toFloat()).putFloat("act", c.act.toFloat()).putInt("def", c.def).apply()

fun loadLog(sp: SharedPreferences): Map<String, List<Entry>> = runCatching {
    val o = JSONObject(sp.getString("log", "{}") ?: "{}")
    o.keys().asSequence().associateWith { k ->
        val a = o.getJSONArray(k)
        List(a.length()) { i ->
            val e = a.getJSONObject(i)
            Entry(e.getLong("id"), e.getString("name"), e.getDouble("kcal"), e.getDouble("p"), e.getDouble("c"), e.getDouble("f"))
        }
    }
}.getOrDefault(emptyMap())

fun saveLog(sp: SharedPreferences, m: Map<String, List<Entry>>) {
    val o = JSONObject()
    m.forEach { (k, v) ->
        if (v.isNotEmpty()) {
            o.put(k, JSONArray(v.map { e ->
                JSONObject().put("id", e.id).put("name", e.name).put("kcal", e.kcal).put("p", e.p).put("c", e.c).put("f", e.f)
            }))
        }
    }
    sp.edit().putString("log", o.toString()).apply()
}

private fun postCompletion(endpoint: String, key: String, body: JSONObject): Pair<Int, String> {
    val con = (URL(endpoint).openConnection() as HttpURLConnection).apply {
        requestMethod = "POST"
        connectTimeout = 15000
        readTimeout = 60000
        doOutput = true
        setRequestProperty("Content-Type", "application/json")
        setRequestProperty("Authorization", "Bearer $key")
    }
    return try {
        con.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
        val code = con.responseCode
        val stream = if (code in 200..299) con.inputStream else con.errorStream
        val txt = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
        code to txt
    } finally {
        con.disconnect()
    }
}

suspend fun estimate(cfg: Cfg, text: String): List<Entry> = withContext(Dispatchers.IO) {
    if (cfg.key.isBlank()) error("Inserisci il token nelle impostazioni.")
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

    var (code, txt) = postCompletion(endpoint, cfg.key.trim(), buildBody(true))
    if (code == 400 && txt.contains("response_format", ignoreCase = true)) {
        val retry = postCompletion(endpoint, cfg.key.trim(), buildBody(false))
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
            id = System.nanoTime() + i,
            name = o.optString("name", "Alimento").trim().ifBlank { "Alimento" }.take(80),
            kcal = max(0.0, o.optDouble("kcal", 0.0)),
            p = max(0.0, o.optDouble("p", 0.0)),
            c = max(0.0, o.optDouble("c", 0.0)),
            f = max(0.0, o.optDouble("f", 0.0))
        )
    }
}

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(AndroidColor.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(AndroidColor.TRANSPARENT)
        )
        super.onCreate(savedInstanceState)
        val sp = getSharedPreferences("cd", MODE_PRIVATE)
        setContent {
            MaterialTheme(
                colorScheme = darkColorScheme(
                    primary = Ac, onPrimary = Color(0xFF0F1A16), background = Bg, onBackground = Tx,
                    surface = Sf, onSurface = Tx, surfaceVariant = Sf, onSurfaceVariant = Mt, outline = Ln
                )
            ) { App(sp) }
        }
    }
}

@Composable
fun App(sp: SharedPreferences) {
    var cfg by remember { mutableStateOf(loadCfg(sp)) }
    var log by remember { mutableStateOf(loadLog(sp)) }
    var day by remember { mutableStateOf(LocalDate.now()) }
    var q by remember { mutableStateOf("") }
    var msg by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var dlg by remember { mutableStateOf(!sp.contains("model")) }
    var editEntry by remember { mutableStateOf<Entry?>(null) }
    var addManual by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val focus = LocalFocusManager.current

    val k = day.toString()
    val list = log[k].orEmpty()
    val t = target(cfg)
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
                val added = estimate(cfg, query)
                log = log + (targetDayKey to (log[targetDayKey].orEmpty() + added))
                saveLog(sp, log)
                q = ""
                msg = ""
            } catch (e: Exception) {
                msg = e.message ?: "Connessione non riuscita."
            }
            busy = false
        }
    }

    Column(
        Modifier
            .fillMaxSize()
            .background(Bg)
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
                Text(label, color = Tx, fontSize = 17.sp)
            }
            TextButton({ day = day.plusDays(1); if (!busy) msg = "" }) { Text("›", fontSize = 22.sp) }
            TextButton({ dlg = true }) { Text("Impostazioni") }
        }

        Box(Modifier.padding(top = 12.dp).size(220.dp), contentAlignment = Alignment.Center) {
            Canvas(Modifier.fillMaxSize()) {
                val w = 14.dp.toPx()
                val s = Size(size.width - w, size.height - w)
                val tl = Offset(w / 2, w / 2)
                drawArc(Sf, 0f, 360f, false, tl, s, style = Stroke(w))
                val progress = if (t.t > 0) min(kcal / t.t, 1.0).toFloat() else 0f
                drawArc(if (over) Wa else Ac, -90f, 360f * progress, false, tl, s, style = Stroke(w, cap = StrokeCap.Round))
            }
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text(nInt(abs(rem)), fontSize = 42.sp, fontFamily = FontFamily.Serif, fontWeight = FontWeight.SemiBold)
                Text(if (over) "kcal oltre l’obiettivo" else "kcal rimaste", color = Mt, fontSize = 13.sp)
            }
        }

        Text(
            "Obiettivo ${nInt(t.t)} kcal · mantenimento ${n(t.tdee)}" + if (t.clamped) " · limitato al minimo" else "",
            color = Mt,
            fontSize = 13.sp,
            textAlign = TextAlign.Center,
            modifier = Modifier.padding(vertical = 8.dp)
        )

        Row(Modifier.fillMaxWidth().padding(bottom = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf("Proteine" to list.sumOf { it.p }, "Carboidrati" to list.sumOf { it.c }, "Grassi" to list.sumOf { it.f }).forEach { (l, v) ->
                Surface(Modifier.weight(1f), color = Sf, shape = RoundedCornerShape(12.dp)) {
                    Column(Modifier.padding(10.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Text("${n(v)} g", fontWeight = FontWeight.SemiBold)
                        Text(l, color = Mt, fontSize = 12.sp)
                    }
                }
            }
        }

        Row(
            Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Field(
                l = "Cosa hai mangiato?",
                v = q,
                on = { q = it; if (!busy && msg.isNotEmpty()) msg = "" },
                mod = Modifier.weight(1f),
                ime = ImeAction.Send,
                onDone = { submitEstimate() }
            )
            Button(enabled = !busy, onClick = { submitEstimate() }) { Text("Stima") }
            OutlinedButton(
                enabled = !busy,
                onClick = { addManual = true },
                contentPadding = PaddingValues(horizontal = 12.dp)
            ) { Text("+") }
        }

        if (msg.isNotEmpty()) {
            Text(
                msg,
                color = if (busy) Mt else Wa,
                fontSize = 13.sp,
                modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp)
            )
        } else {
            Spacer(Modifier.height(8.dp))
        }

        LazyColumn(Modifier.weight(1f)) {
            if (list.isEmpty()) {
                item {
                    Text(
                        "Ancora niente. Descrivi cosa hai mangiato oppure premi + per aggiungere manualmente.",
                        color = Mt,
                        modifier = Modifier.padding(20.dp)
                    )
                }
            }
            items(list, key = { it.id }) { e ->
                Row(
                    Modifier
                        .fillMaxWidth()
                        .clickable { editEntry = e }
                        .padding(vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(Modifier.weight(1f).padding(end = 8.dp)) {
                        Text(e.name, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        Text("P ${n(e.p)} · C ${n(e.c)} · G ${n(e.f)}", color = Mt, fontSize = 12.sp)
                    }
                    Text("${n(e.kcal)} kcal", fontWeight = FontWeight.SemiBold)
                    TextButton({
                        log = log + (k to list.filter { it.id != e.id })
                        saveLog(sp, log)
                    }) { Text("Elimina", color = Mt) }
                }
                HorizontalDivider(color = Ln)
            }
        }
    }

    if (dlg) {
        SettingsDialog(cfg, { cfg = it; saveCfg(sp, it); dlg = false }, { dlg = false })
    }

    editEntry?.let { targetEntry ->
        EntryDialog(
            initial = targetEntry,
            onSave = { updated ->
                log = log + (k to list.map { if (it.id == updated.id) updated else it })
                saveLog(sp, log)
                editEntry = null
            },
            onClose = { editEntry = null }
        )
    }

    if (addManual) {
        EntryDialog(
            initial = null,
            onSave = { created ->
                log = log + (k to (list + created))
                saveLog(sp, log)
                addManual = false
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
fun EntryDialog(initial: Entry?, onSave: (Entry) -> Unit, onClose: () -> Unit) {
    var name by remember { mutableStateOf(initial?.name ?: "") }
    var kcal by remember { mutableStateOf(initial?.let { fmtEdit(it.kcal) } ?: "") }
    var p by remember { mutableStateOf(initial?.let { fmtEdit(it.p) } ?: "0") }
    var c by remember { mutableStateOf(initial?.let { fmtEdit(it.c) } ?: "0") }
    var f by remember { mutableStateOf(initial?.let { fmtEdit(it.f) } ?: "0") }

    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(if (initial == null) "Aggiungi alimento" else "Modifica alimento") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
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
                        id = initial?.id ?: System.nanoTime(),
                        name = name.trim().ifBlank { "Alimento" }.take(80),
                        kcal = max(0.0, kcal.replace(',', '.').toDoubleOrNull() ?: 0.0),
                        p = max(0.0, p.replace(',', '.').toDoubleOrNull() ?: 0.0),
                        c = max(0.0, c.replace(',', '.').toDoubleOrNull() ?: 0.0),
                        f = max(0.0, f.replace(',', '.').toDoubleOrNull() ?: 0.0)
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
    var url by remember { mutableStateOf(c.url) }
    var male by remember { mutableStateOf(c.male) }
    var age by remember { mutableStateOf(c.age.toString()) }
    var h by remember { mutableStateOf(c.h.toString()) }
    var w by remember { mutableStateOf(fmtEdit(c.w)) }
    var act by remember { mutableStateOf(c.act) }
    var def by remember { mutableStateOf(c.def.toString()) }

    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("Impostazioni") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Field(
                    l = "Token API",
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
                Field("Endpoint (compatibile OpenAI)", url, { url = it })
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
                    "Obiettivo minimo: 1.200 kcal (donna) o 1.500 kcal (uomo). Per deficit prolungati o condizioni mediche parlane con un medico o un dietista.",
                    color = Mt,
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
                        url = url.trim().ifBlank { "[https://api.groq.com/openai/v1/chat/completions](https://api.groq.com/openai/v1/chat/completions)" },
                        male = male,
                        age = (age.toIntOrNull() ?: c.age).coerceIn(10, 120),
                        h = (h.toIntOrNull() ?: c.h).coerceIn(100, 250),
                        w = (w.replace(',', '.').toDoubleOrNull() ?: c.w).coerceIn(30.0, 350.0),
                        act = act,
                        def = (def.toIntOrNull() ?: c.def).coerceIn(0, 2500)
                    )
                )
            }) { Text("Salva") }
        },
        dismissButton = { TextButton(onClose) { Text("Annulla") } }
    )
}