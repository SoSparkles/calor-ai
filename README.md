# CalorAI

Applicazione multi-piattaforma per gestire il deficit calorico, i macronutrienti e il peso corporeo tramite intelligenza artificiale, composta da app Android nativa (**Kotlin + Jetpack Compose**), Web App (**React + Vite + Tailwind CSS**) e app iOS nativa (**SwiftUI**).

## Funzionalità
- **Stima IA da testo e foto**: descrivi cosa hai mangiato oppure carica/scatta la foto di un piatto o di un'etichetta nutrizionale; attualmente viene usato un endpoint compatibile OpenAI (Groq di default) per stimare calorie, proteine, carboidrati e grassi, con l'obiettivo futuro di supportare qualsiasi modello o provider IA.
- **Diario giornaliero e fasce pasto**: organizzazione per *Colazione*, *Pranzo*, *Cena* e *Spuntino* con inserimento/modifica manuale e navigazione tra i giorni.
- **Fabbisogno e andamento**: calcolo BMR e TDEE con formula di Mifflin-St Jeor, anello calorico giornaliero e grafici a **7 e 30 giorni** per calorie e peso corporeo.
- **Obiettivi macro**: imposta i target giornalieri di proteine, carboidrati e grassi; i target si sincronizzano tra Web, Android e iOS.
- **Alimenti salvati e codici a barre (Web)**: reinserisci gli alimenti preferiti senza stima IA oppure scansiona con la fotocamera o inserisci un codice EAN/UPC per cercare i valori nutrizionali su Open Food Facts.
- **Backup storico (Web)**: dalle **Impostazioni** esporta un backup JSON senza credenziali, ripristinalo in seguito o scarica lo storico in CSV.
- **Sync privato tra dispositivi**: inserendo un Personal Access Token (PAT) GitHub con permesso `gist`, i dati si sincronizzano automaticamente tramite un Gist privato (`calorai_sync.json`), senza server esterni.
- Gli endpoint IA personalizzati devono usare HTTPS; HTTP è accettato solo per `localhost` durante lo sviluppo.

## Struttura del progetto
- `app/` — App Android nativa in Kotlin e Jetpack Compose.
- `web/` — Web App in React 19, Vite e Tailwind CSS v4.
- `ios/` — App iOS nativa in SwiftUI (progetto generato tramite XcodeGen).
- `.github/workflows/` — Pipeline CI/CD per build APK (`build-apk.yml`), build IPA iOS su push a `main` e sui tag (`build-ios.yml`) e deploy su GitHub Pages (`deploy-web.yml`).

## Sito web (GitHub Pages)
La Web App viene compilata automaticamente dalla cartella `web/` tramite GitHub Actions:

1. Assicurati che la repository sia **Pubblica** (richiesto da GitHub Pages sui piani gratuiti).
2. Vai su **Settings → Pages** della repository.
3. In **Build and deployment**, imposta **Source** su **GitHub Actions**.
4. Ogni push su `main` avvia **Deploy Web to GitHub Pages**, che compila e pubblica il sito su `https://sosparkles.github.io/calor-ai/`, senza attendere le release Android/iOS.

GitHub Pages è pubblico: chiunque abbia il link può usare la versione pubblicata. Per provare le modifiche prima di inviarle su `main`, avvia la Web App localmente; la preview su `localhost` è accessibile dal tuo dispositivo e non viene pubblicata.

### Sviluppo locale (Web)
```bash
cd web
npm ci
npm run dev
```

## Release Android (`.apk`) e iOS (`.ipa`)
I workflow partono quando invii un tag SemVer valido, ad esempio `v2.2.0` oppure `v2.2.0-beta.1`. I tag con suffisso `-beta` generano una prerelease GitHub; i tag senza suffisso generano una release stabile. Ogni release include `SHA256SUMS.txt` con i checksum SHA-256. Il workflow Android usa un versionCode di release basato sul numero di esecuzione con offset, così resta sopra il fallback locale. Gli artefatti allegati sono:
- **`CalorAI-<tag>.apk`** per Android.
- **`CalorAI-<tag>.ipa`** per iOS, non firmato e da firmare per il sideloading.

Per firmare l'APK di release, configura nei **Settings → Secrets and variables → Actions** della repository i secret `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` e `ANDROID_KEY_PASSWORD`. Mantieni al sicuro la keystore e riusa sempre la stessa per gli aggiornamenti Android. L'updater Android verifica il checksum dichiarato dalla release e che la firma corrisponda all'app installata prima di aprire l'installer.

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

La sincronizzazione unisce i dati dopo aver letto il Gist, ma l'API GitHub Gist non offre una precondizione atomica documentata per gli aggiornamenti. Evita quindi di sincronizzare contemporaneamente da più dispositivi: in quel caso l'ultimo aggiornamento può sovrascrivere quello appena inviato dall'altro dispositivo.

## Roadmap IA
- Attualmente la stima da testo e immagine utilizza endpoint compatibili OpenAI (con configurazione predefinita su Groq).
- In futuro verrà implementato il supporto a **qualsiasi modello IA** (ad esempio diversi provider cloud o modelli locali/custom), così da poter scegliere liberamente il motore di stima più adatto alle proprie esigenze.

Licenza MIT.
