# CalorAI

Tracker multi-piattaforma per deficit calorico, macronutrienti e peso corporeo con stima IA da testo e foto, ricerca codici a barre e sincronizzazione privata su GitHub Gist.

**[Apri la Web App](https://sosparkles.github.io/calor-ai/)** · **[Scarica le Release (APK / IPA)](https://github.com/sosparkles/calor-ai/releases)**

---

**CalorAI** semplifica il monitoraggio di calorie e macronutrienti unendo un'interfaccia nativa su **Android** (Kotlin + Jetpack Compose), **iOS** (SwiftUI) e **Web** (React + Vite + Tailwind CSS) a un sistema di sincronizzazione serverless basato sul tuo GitHub Gist privato, senza alcun server esterno.

## Funzionalità

- **Stima IA da testo e foto**: descrivi cosa hai mangiato oppure carica/scatta la foto di un piatto o di un'etichetta nutrizionale per stimare calorie, proteine, carboidrati, grassi e fibre alimentari. Il contatore delle fibre giornaliere è disponibile su Web, Android e iOS. Attualmente utilizza endpoint compatibili OpenAI (Groq di default), con supporto pianificato per qualsiasi modello o provider IA.
- **Diario giornaliero e fasce pasto**: organizza i pasti in *Colazione*, *Pranzo*, *Cena* e *Spuntino* con inserimento o modifica manuale e navigazione rapida tra i giorni.
- **Fabbisogno e andamento**: calcola BMR e TDEE tramite la formula di Mifflin-St Jeor, visualizza l'anello calorico giornaliero e monitora i trend a **7 e 30 giorni** per calorie e peso corporeo.
- **Obiettivi macro**: imposta i target giornalieri di proteine, carboidrati e grassi sincronizzati automaticamente tra Web, Android e iOS.
- **Alimenti salvati e codici a barre *(Web)***: reinserisci gli alimenti frequenti senza consumare chiamate IA oppure cerca i valori nutrizionali tramite codice EAN/UPC su **Open Food Facts**.
- **Backup storico *(Web)***: esporta un backup completo in JSON (privo di credenziali), ripristinalo in qualsiasi momento o scarica lo storico in formato CSV.
- **Sync privato tra dispositivi**: collegando un Personal Access Token (PAT) GitHub con permesso `gist`, i dati si sincronizzano automaticamente tramite un Gist privato (`calorai_sync.json`).

> **Nota sulla sicurezza degli endpoint:** gli endpoint IA personalizzati devono utilizzare obbligatoriamente il protocollo **HTTPS**; **HTTP** è consentito esclusivamente su `localhost` in fase di sviluppo locale.

## Struttura del progetto

| Percorso | Descrizione |
| :--- | :--- |
| `app/` | App Android nativa sviluppata in Kotlin e Jetpack Compose. |
| `web/` | Web App sviluppata in React 19, Vite e Tailwind CSS v4. |
| `ios/` | App iOS nativa in SwiftUI (progetto generato tramite XcodeGen). |
| `.github/workflows/` | Pipeline CI/CD per build APK (`build-apk.yml`), build IPA iOS (`build-ios.yml`) e deploy Web (`deploy-web.yml`). |

## Sito web e sviluppo locale

### Deploy su GitHub Pages

La Web App viene compilata e pubblicata automaticamente dalla cartella `web/` tramite GitHub Actions:

1. Assicurati che la repository sia **Pubblica** (requisito di GitHub Pages per i piani gratuiti).
2. Vai su **Settings → Pages** nella repository.
3. In **Build and deployment**, imposta **Source** su **GitHub Actions**.
4. Ogni push su `main` avvia il workflow *Deploy Web to GitHub Pages*, pubblicando il sito su [sosparkles.github.io/calor-ai](https://sosparkles.github.io/calor-ai/) in modo indipendente dalle release mobile.

> GitHub Pages è pubblico: chiunque disponga del link può accedere alla versione pubblicata. Per testare le modifiche in privato prima di inviarle su `main`, utilizza il server di sviluppo locale.

### Avvio in locale (Web)

```bash
cd web
npm ci
npm run dev
```

## Release Android (`.apk`) e iOS (`.ipa`)

I workflow di rilascio si attivano al push di un tag SemVer valido (ad esempio `v2.2.0` o `v2.2.0-beta.1`):

- I tag con suffisso `-beta` pubblicano una **prerelease** su GitHub; i tag senza suffisso pubblicano una **release stabile**.
- Ogni release include il file `SHA256SUMS.txt` con i checksum SHA-256 degli artefatti.
- Il workflow Android calcola un `versionCode` basato sul numero di esecuzione della pipeline con offset, garantendo che resti sempre superiore al fallback locale.

**Artefatti generati:**
- `CalorAI-<tag>.apk` — Pacchetto Android **già firmato** e pronto per gli aggiornamenti automatici in-app.
- `CalorAI-<tag>.ipa` — Pacchetto iOS non firmato, pronto per la firma e il sideloading.

### Firma dell'APK, auto-aggiornamento e fork della repository

Gli APK ufficiali distribuiti nelle Release di questa repository sono **già firmati**: prima di avviare l'installazione di un nuovo aggiornamento, l'updater integrato nell'app Android verifica automaticamente sia il checksum SHA-256 dichiarato nella release sia la corrispondenza della firma crittografica con l'app già installata.

**Se vuoi copiare o fare un fork della repository** per generare le tue release personalizzate tramite GitHub Actions, dovrai configurare la tua keystore aggiungendo i seguenti secret in **Settings → Secrets and variables → Actions** della tua repository:

- `ANDROID_KEYSTORE_BASE64`
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`

Conserva con cura il file keystore e riutilizza sempre lo stesso per tutte le release successive, così da mantenere funzionanti gli aggiornamenti automatici sulle tue build.

## Tutorial: sincronizzazione con Personal Access Token (PAT)

Per sincronizzare i dati tra Web App e app mobile tramite un Gist privato (`calorai_sync.json`), genera un **Personal Access Token (classic)** su GitHub:

1. **Apri le impostazioni dei token**: clicca sulla tua immagine profilo in alto a destra su GitHub → **Settings** → scorri fino in fondo nel menu a sinistra su **Developer settings** → **Personal access tokens** → **Tokens (classic)**.
2. **Crea un nuovo token**: clicca su **Generate new token** → **Generate new token (classic)**.
3. **Configura nome e scadenza**:
   - In **Note**, inserisci un nome identificativo (es. `CalorAI Sync`).
   - In **Expiration**, seleziona la durata preferita (es. `90 days` oppure `No expiration`).
4. **Seleziona i permessi**: in **Select scopes**, spunta **esclusivamente `gist`** (non sono necessari altri permessi).
5. **Genera e copia il token**: clicca su **Generate token** in fondo alla pagina e copia subito la stringa (`ghp_...`), poiché GitHub la mostra una sola volta.
6. **Collega CalorAI**:
   - Apri **Impostazioni** nella Web App o nell'app (Android / iOS).
   - Incolla il token nel campo **Token GitHub**.
   - Lascia vuoto il campo **Gist ID** per rilevare automaticamente un Gist esistente contenente `calorai_sync.json` oppure crearne uno nuovo privato.
   - Salva per avviare la prima sincronizzazione.
7. **Gestione e sicurezza**: il PAT viene salvato esclusivamente in locale sul dispositivo o nel browser e non viene mai caricato sul Gist. In caso di smarrimento o revoca, genera un nuovo token ripetendo i passaggi precedenti e aggiornalo nelle Impostazioni.

> **Avviso sulla sincronizzazione simultanea:** CalorAI unisce i dati locali e remoti dopo aver letto il Gist, ma l'API GitHub Gist non espone una precondizione atomica per la scrittura. Evita di avviare la sincronizzazione contemporaneamente da più dispositivi per prevenire sovrascritture dell'ultimo aggiornamento inviato.

## Roadmap IA

- **Stato attuale**: la stima nutrizionale da testo e immagini utilizza endpoint compatibili con le API OpenAI (configurati su Groq come provider predefinito).
- **Sviluppi futuri**: integrazione di un'architettura multi-provider per supportare qualsiasi modello IA (altri provider cloud, modelli self-hosted o locali), lasciando all'utente la libertà di scegliere il motore di stima più adatto.

## Licenza

Distribuito sotto licenza **MIT**.