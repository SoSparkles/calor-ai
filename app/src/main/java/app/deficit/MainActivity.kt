package app.deficit

import android.content.SharedPreferences
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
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
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToLong

val Bg = Color(0xFF14181A); val Sf = Color(0xFF1D2326); val Ln = Color(0xFF2B3338)
val Tx = Color(0xFFE6E9E4); val Mt = Color(0xFF8D9A96); val Ac = Color(0xFF7FB7A4); val Wa = Color(0xFFD9A35F)

val ACTS = listOf(1.2 to "Sedentaria", 1.375 to "Leggera (1–3 allenamenti a settimana)", 1.55 to "Moderata (3–5 allenamenti)", 1.725 to "Alta (6–7 allenamenti)")
const val PROMPT = """Sei un nutrizionista. Stima calorie e macronutrienti di ciò che descrive l’utente: usa i grammi indicati, altrimenti una porzione tipica. Rispondi SOLO con JSON nel formato {"items":[{"name":"...","kcal":0,"p":0,"c":0,"f":0}]}, con p, c, f in grammi e un elemento per ogni alimento."""

data class Cfg(
    val key: String = "", val model: String = "llama-3.3-70b-versatile",
    val url: String = "https://api.groq.com/openai/v1/chat/completions",
    val male: Boolean = false, val age: Int = 30, val h: Int = 170, val w: Double = 70.0,
    val act: Double = 1.375, val def: Int = 500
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

fun loadCfg(sp: SharedPreferences): Cfg {
    val d = Cfg()
    return Cfg(
        sp.getString("key", d.key)!!, sp.getString("model", d.model)!!, sp.getString("url", d.url)!!,
        sp.getBoolean("male", d.male), sp.getInt("age", d.age), sp.getInt("h", d.h),
        sp.getFloat("w", d.w.toFloat()).toDouble(), sp.getFloat("act", d.act.toFloat()).toDouble(), sp.getInt("def", d.def)
    )
}
fun saveCfg(sp: SharedPreferences, c: Cfg) = sp.edit()
    .putString("key", c.key).putString("model", c.model).putString("url", c.url).putBoolean("male", c.male)
    .putInt("age", c.age).putInt("h", c.h).putFloat("w", c.w.toFloat()).putFloat("act", c.act.toFloat()).putInt("def", c.def).apply()

fun loadLog(sp: SharedPreferences): Map<String, List<Entry>> {
    val o = JSONObject(sp.getString("log", "{}")!!)
    return o.keys().asSequence().associateWith { k ->
        val a = o.getJSONArray(k)
        List(a.length()) { i ->
            val e = a.getJSONObject(i)
            Entry(e.getLong("id"), e.getString("name"), e.getDouble("kcal"), e.getDouble("p"), e.getDouble("c"), e.getDouble("f"))
        }
    }
}
fun saveLog(sp: SharedPreferences, m: Map<String, List<Entry>>) {
    val o = JSONObject()
    m.forEach { (k, v) ->
        o.put(k, JSONArray(v.map { e ->
            JSONObject().put("id", e.id).put("name", e.name).put("kcal", e.kcal).put("p", e.p).put("c", e.c).put("f", e.f)
        }))
    }
    sp.edit().putString("log", o.toString()).apply()
}

suspend fun estimate(cfg: Cfg, text: String): List<Entry> = withContext(Dispatchers.IO) {
    if (cfg.key.isBlank()) error("Inserisci il token nelle impostazioni.")
    val body = JSONObject().put("model", cfg.model).put("temperature", 0.2)
        .put("response_format", JSONObject().put("type", "json_object"))
        .put("messages", JSONArray()
            .put(JSONObject().put("role", "system").put("content", PROMPT))
            .put(JSONObject().put("role", "user").put("content", text)))
    val con = URL(cfg.url).openConnection() as HttpURLConnection
    con.requestMethod = "POST"; con.connectTimeout = 15000; con.readTimeout = 60000; con.doOutput = true
    con.setRequestProperty("Content-Type", "application/json")
    con.setRequestProperty("Authorization", "Bearer ${cfg.key}")
    con.outputStream.use { it.write(body.toString().toByteArray()) }
    val ok = con.responseCode in 200..299
    val txt = (if (ok) con.inputStream else con.errorStream).bufferedReader().use { it.readText() }
    if (!ok) error("Errore ${con.responseCode}: " + runCatching { JSONObject(txt).getJSONObject("error").getString("message") }.getOrDefault(""))
    val content = JSONObject(txt).getJSONArray("choices").getJSONObject(0).getJSONObject("message").getString("content")
    val items = JSONObject(content).getJSONArray("items")
    if (items.length() == 0) error("Risposta non valida. Riprova.")
    List(items.length()) { i ->
        val o = items.getJSONObject(i)
        Entry(System.nanoTime() + i, o.optString("name", "Alimento").take(80),
            max(0.0, o.optDouble("kcal", 0.0)), max(0.0, o.optDouble("p", 0.0)),
            max(0.0, o.optDouble("c", 0.0)), max(0.0, o.optDouble("f", 0.0)))
    }
}

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val sp = getSharedPreferences("cd", MODE_PRIVATE)
        setContent {
            MaterialTheme(colorScheme = darkColorScheme(
                primary = Ac, onPrimary = Color(0xFF0F1A16), background = Bg, onBackground = Tx,
                surface = Sf, onSurface = Tx, surfaceVariant = Sf, onSurfaceVariant = Mt, outline = Ln
            )) { App(sp) }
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
    val scope = rememberCoroutineScope()

    val k = day.toString()
    val list = log[k].orEmpty()
    val t = target(cfg)
    val kcal = list.sumOf { it.kcal }
    val rem = t.t - kcal
    val over = rem < 0

    Column(Modifier.fillMaxSize().background(Bg).systemBarsPadding().padding(horizontal = 18.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            TextButton({ day = day.minusDays(1) }) { Text("‹", fontSize = 22.sp) }
            TextButton({ day = LocalDate.now() }, Modifier.weight(1f)) {
                Text(if (day == LocalDate.now()) "Oggi" else day.format(DateTimeFormatter.ofPattern("EEE d MMM", Locale.ITALIAN)), color = Tx, fontSize = 17.sp)
            }
            TextButton({ day = day.plusDays(1) }) { Text("›", fontSize = 22.sp) }
            TextButton({ dlg = true }) { Text("Impostazioni") }
        }
        Box(Modifier.padding(top = 12.dp).size(220.dp), contentAlignment = Alignment.Center) {
            Canvas(Modifier.fillMaxSize()) {
                val w = 14.dp.toPx()
                val s = Size(size.width - w, size.height - w)
                val tl = Offset(w / 2, w / 2)
                drawArc(Sf, 0f, 360f, false, tl, s, style = Stroke(w))
                drawArc(if (over) Wa else Ac, -90f, 360f * min(kcal / t.t, 1.0).toFloat(), false, tl, s, style = Stroke(w, cap = StrokeCap.Round))
            }
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text(n(Math.abs(rem)), fontSize = 42.sp, fontFamily = FontFamily.Serif, fontWeight = FontWeight.SemiBold)
                Text(if (over) "kcal oltre l’obiettivo" else "kcal rimaste", color = Mt, fontSize = 13.sp)
            }
        }
        Text("Obiettivo ${n(t.t.toDouble())} kcal · mantenimento ${n(t.tdee)}" + if (t.clamped) " · limitato al minimo" else "",
            color = Mt, fontSize = 13.sp, textAlign = TextAlign.Center, modifier = Modifier.padding(vertical = 8.dp))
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
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Field("Cosa hai mangiato?", q, { q = it }, mod = Modifier.weight(1f))
            Button(enabled = !busy, onClick = {
                if (q.isNotBlank()) {
                    busy = true; msg = "Sto stimando…"
                    val key = k
                    scope.launch {
                        try {
                            val new = estimate(cfg, q.trim())
                            log = log + (key to (log[key].orEmpty() + new)); saveLog(sp, log)
                            q = ""; msg = ""
                        } catch (e: Exception) { msg = e.message ?: "Connessione non riuscita." }
                        busy = false
                    }
                }
            }) { Text("Stima") }
        }
        Text(msg, color = if (busy) Mt else Wa, fontSize = 13.sp, modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp))
        LazyColumn(Modifier.weight(1f)) {
            if (list.isEmpty()) item { Text("Ancora niente. Descrivi qui sopra cosa hai mangiato.", color = Mt, modifier = Modifier.padding(20.dp)) }
            items(list, key = { it.id }) { e ->
                Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(e.name)
                        Text("P ${n(e.p)} · C ${n(e.c)} · G ${n(e.f)}", color = Mt, fontSize = 12.sp)
                    }
                    Text("${n(e.kcal)} kcal", fontWeight = FontWeight.SemiBold)
                    TextButton({ log = log + (k to list.filter { it.id != e.id }); saveLog(sp, log) }) { Text("Elimina", color = Mt) }
                }
                HorizontalDivider(color = Ln)
            }
        }
    }
    if (dlg) SettingsDialog(cfg, { cfg = it; saveCfg(sp, it); dlg = false }, { dlg = false })
}

@Composable
fun Field(l: String, v: String, on: (String) -> Unit, num: Boolean = false, pw: Boolean = false, mod: Modifier = Modifier.fillMaxWidth()) =
    OutlinedTextField(v, on, mod, label = { Text(l) }, singleLine = true,
        visualTransformation = if (pw) PasswordVisualTransformation() else VisualTransformation.None,
        keyboardOptions = KeyboardOptions(keyboardType = if (num) KeyboardType.Decimal else KeyboardType.Text))

@Composable
fun SettingsDialog(c: Cfg, onSave: (Cfg) -> Unit, onClose: () -> Unit) {
    var key by remember { mutableStateOf(c.key) }
    var model by remember { mutableStateOf(c.model) }
    var url by remember { mutableStateOf(c.url) }
    var male by remember { mutableStateOf(c.male) }
    var age by remember { mutableStateOf(c.age.toString()) }
    var h by remember { mutableStateOf(c.h.toString()) }
    var w by remember { mutableStateOf(c.w.toString()) }
    var act by remember { mutableStateOf(c.act) }
    var def by remember { mutableStateOf(c.def.toString()) }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("Impostazioni") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Field("Token API", key, { key = it }, pw = true)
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
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        RadioButton(act == v, { act = v }); Text(l, fontSize = 14.sp)
                    }
                }
                Field("Deficit giornaliero (kcal)", def, { def = it }, num = true)
                Text("Obiettivo minimo: 1.200 kcal (donna) o 1.500 kcal (uomo). Per deficit prolungati o condizioni mediche parlane con un medico o un dietista.", color = Mt, fontSize = 12.sp)
            }
        },
        confirmButton = {
            TextButton({
                onSave(Cfg(key.trim(), model.trim(), url.trim(), male, age.toIntOrNull() ?: c.age, h.toIntOrNull() ?: c.h,
                    w.replace(',', '.').toDoubleOrNull() ?: c.w, act, def.toIntOrNull() ?: c.def))
            }) { Text("Salva") }
        },
        dismissButton = { TextButton(onClose) { Text("Annulla") } }
    )
}
