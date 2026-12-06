# CalorAI (Android + Web)

App Android nativa (**Kotlin + Jetpack Compose**) e Web App (**React + Vite + Tailwind CSS**) sincronizzate per gestire il deficit calorico, i macronutrienti e il peso tramite IA.

## Funzionalità
- **Stima IA da testo e foto**: descrivi cosa hai mangiato oppure carica la foto di un piatto o di un'etichetta nutrizionale; un modello compatibile OpenAI (Groq di default) calcola kcal, proteine, carboidrati e grassi.
- **Diario giornaliero e fasce pasto**: registrazione per *Colazione*, *Pranzo*, *Cena* e *Spuntino* con modifica manuale e navigazione tra i giorni.
- **Fabbisogno e andamento**: calcolo BMR e TDEE con formula di Mifflin-St Jeor, anello calorico giornaliero e grafici a **7 e 30 giorni** per calorie e peso corporeo.
- **Sync privato tra telefono e PC**: inserendo un Personal Access Token GitHub con permesso `gist`, l'app Android e il sito web si sincronizzano automaticamente tramite un Gist privato (`calorai_sync.json`), senza server esterni.

## Struttura del progetto
- `app/` — App Android nativa in Kotlin e Jetpack Compose.
- `web/` — Web App in React 19, Vite e Tailwind CSS v4.
- `.github/workflows/` — Pipeline CI/CD per la build dell'APK Android (`build.yml`) e il deploy automatico su GitHub Pages (`deploy-web.yml`).

## Attivare il sito web (GitHub Pages)
La Web App viene compilata automaticamente da `web/` tramite GitHub Actions (la vecchia cartella `/docs` non è più utilizzata):

1. Assicurati che la repository sia **Pubblica** (richiesto da GitHub Pages sui piani gratuiti).
2. Vai su **Settings → Pages** della repository.
3. In **Build and deployment**, imposta **Source** su **GitHub Actions**.
4. Ogni push su `main` che modifica `web/` avvia il workflow **Deploy Web to GitHub Pages** e pubblica il sito su `https://sosparkles.github.io/deficit-tracker/`.

## Sviluppo locale (Web)
```bash
cd web
npm install
npm run dev