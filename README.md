# CalorAI

Applicazione multi-piattaforma per gestire il deficit calorico, i macronutrienti e il peso corporeo tramite intelligenza artificiale, composta da app Android nativa (**Kotlin + Jetpack Compose**), Web App (**React + Vite + Tailwind CSS**) e app iOS nativa (**SwiftUI**).

## Funzionalità
- **Stima IA da testo e foto**: descrivi cosa hai mangiato oppure carica/scatta la foto di un piatto o di un'etichetta nutrizionale; attualmente viene usato un endpoint compatibile OpenAI (Groq di default) per stimare calorie, proteine, carboidrati e grassi, con l'obiettivo futuro di supportare qualsiasi modello o provider IA.
- **Diario giornaliero e fasce pasto**: organizzazione per *Colazione*, *Pranzo*, *Cena* e *Spuntino* con inserimento/modifica manuale e navigazione tra i giorni.
- **Fabbisogno e andamento**: calcolo BMR e TDEE con formula di Mifflin-St Jeor, anello calorico giornaliero e grafici a **7 e 30 giorni** per calorie e peso corporeo.
- **Sync privato tra dispositivi**: inserendo un Personal Access Token (PAT) GitHub con permesso `gist`, i dati si sincronizzano automaticamente tramite un Gist privato (`calorai_sync.json`), senza server esterni.

## Struttura del progetto
- `app/` — App Android nativa in Kotlin e Jetpack Compose.
- `web/` — Web App in React 19, Vite e Tailwind CSS v4.
- `ios/` — App iOS nativa in SwiftUI (progetto generato tramite XcodeGen).
- `.github/workflows/` — Pipeline CI/CD per build APK (`build-apk.yml`), build IPA iOS (`build-ios.yml`) e deploy su GitHub Pages (`deploy-web.yml`).

## Sito web (GitHub Pages)
La Web App viene compilata automaticamente dalla cartella `web/` tramite GitHub Actions:

1. Assicurati che la repository sia **Pubblica** (richiesto da GitHub Pages sui piani gratuiti).
2. Vai su **Settings → Pages** della repository.
3. In **Build and deployment**, imposta **Source** su **GitHub Actions**.
4. Quando pubblichi una versione creando un tag (`v*` o numerico, ad esempio `v1.2.3`), **Deploy Web to GitHub Pages** compila e pubblica il sito su `https://sosparkles.github.io/calor-ai/`, insieme ai workflow di release.

GitHub Pages è pubblico: chiunque abbia il link può usare la versione pubblicata. Per provare le modifiche prima della release, avvia la Web App localmente; la preview su `localhost` è accessibile dal tuo dispositivo e non viene pubblicata.

### Sviluppo locale (Web)
```bash
cd web
npm ci
npm run dev
```

## Release Android (`.apk`) e iOS (`.ipa`)
Creando un tag (ad esempio `0.0.1a`) e pubblicando una Release su GitHub, i workflow generano e allegano automaticamente:
- **`CalorAI-<tag>.apk`** per Android.
- **`CalorAI-<tag>.ipa`** (non firmato, compilato in SwiftUI su runner macOS) installabile tramite strumenti di sideloading come AltStore, SideStore o Sideloadly.

## Tutorial: creare e usare il Personal Access Token (PAT)
Per sincronizzare i dati tra sito web e app tramite un Gist privato (`calorai_sync.json`) ti serve un **Personal Access Token (classic)** di GitHub:

1. **Apri le impostazioni token su GitHub**: clicca sulla tua immagine del profilo in alto a destra → **Settings** → scorri in fondo a sinistra su **Developer settings** → **Personal access tokens** → **Tokens (classic)**.
2. **Crea un nuovo token**: clicca su **Generate new token** → **Generate new token (classic)**.
3. **Configura nome e scadenza**:
   - In **Note** inserisci un nome descrittivo (es. `CalorAI Sync`).
   - In **Expiration** scegli la durata desiderata (es. 90 giorni o **No expiration**).
4. **Seleziona il permesso necessario**: in **Select scopes** spunta **solo** **`gist`** (non servono altri permessi).
5. **Genera e copia il token**: clicca su **Generate token** in fondo alla pagina e copia subito la stringa generata (`ghp_...`) — GitHub la mostra una sola volta.
6. **Collega CalorAI**:
   - Apri **Impostazioni** sul sito web o nell'app (Android / iOS).
   - Incolla il PAT nel campo **Token GitHub**.
   - Lascia vuoto **Gist ID** per rilevare automaticamente un Gist esistente con `calorai_sync.json` oppure crearne uno privato nuovo.
   - Salva per avviare la sincronizzazione.
7. **Sicurezza**: il PAT resta salvato in locale sul dispositivo o nel browser e non viene mai scritto sul Gist. Se mai dovessi perderlo o revocarlo, ti basterà generarne uno nuovo ripetendo i passaggi sopra e incollarlo nelle Impostazioni.

## Roadmap IA
- Attualmente la stima da testo e immagine utilizza endpoint compatibili OpenAI (con configurazione predefinita su Groq).
- In futuro verrà implementato il supporto a **qualsiasi modello IA** (ad esempio diversi provider cloud o modelli locali/custom), così da poter scegliere liberamente il motore di stima più adatto alle proprie esigenze.

Licenza MIT.
