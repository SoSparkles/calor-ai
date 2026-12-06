# CalorAI

Applicazione multi-piattaforma per gestire il deficit calorico, i macronutrienti e il peso corporeo tramite intelligenza artificiale, composta da app Android nativa (**Kotlin + Jetpack Compose**), Web App (**React + Vite + Tailwind CSS**) e app iOS nativa (**SwiftUI**).

## Funzionalità
- **Stima IA da testo e foto**: descrivi cosa hai mangiato oppure carica/scatta la foto di un piatto o di un'etichetta nutrizionale; attualmente viene usato un endpoint compatibile OpenAI (Groq di default) per stimare calorie, proteine, carboidrati e grassi, con l'obiettivo futuro di supportare qualsiasi modello o provider IA.
- **Diario giornaliero e fasce pasto**: organizzazione per *Colazione*, *Pranzo*, *Cena* e *Spuntino* con inserimento/modifica manuale e navigazione tra i giorni.
- **Fabbisogno e andamento**: calcolo BMR e TDEE con formula di Mifflin-St Jeor, anello calorico giornaliero e grafici a **7 e 30 giorni** per calorie e peso corporeo.
- **Sync privato tra dispositivi**: inserendo un Personal Access Token GitHub con permesso `gist`, i dati si sincronizzano automaticamente tramite un Gist privato (`calorai_sync.json`), senza server esterni.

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
4. Ogni push su `main` che modifica `web/` avvia **Deploy Web to GitHub Pages** e pubblica il sito su `https://sosparkles.github.io/calor-ai/`.

### Sviluppo locale (Web)
```bash
cd web
npm install
npm run dev