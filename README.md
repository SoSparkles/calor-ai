# CalorAI (Android + Web)

App Android nativa (Kotlin + Jetpack Compose) e Web App sincronizzata per gestire il deficit calorico tramite IA.

## Funzionalità
- **Stima IA**: descrivi cosa hai mangiato e un modello compatibile OpenAI (Groq di default) calcola kcal, proteine, carboidrati e grassi.
- **Sync privato tra telefono e PC**: inserendo un Personal Access Token GitHub con permesso `gist`, l'app Android e il sito web si sincronizzano automaticamente tramite un Gist privato (`calorai_sync.json`), senza server esterni.
- **Fabbisogno personalizzato**: calcolo BMR e TDEE con formula di Mifflin-St Jeor e grafico settimanale sul sito.

## Attivare il sito web (GitHub Pages)
1. Vai su **Settings → Pages** della repository.
2. In **Build and deployment**, scegli **Deploy from a branch**, seleziona **`main`** e la cartella **`/docs`**, poi clicca **Save**.
3. Dopo ~1 minuto il sito sarà attivo su `https://sosparkles.github.io/deficit-tracker/`.

## Configurare la sincronizzazione
1. Su GitHub vai su **Settings → Developer settings → Personal access tokens → Tokens (classic)** → **Generate new token (classic)**.
2. Seleziona **solo** la casella **`gist`** e genera il token.
3. Incolla lo stesso token nelle impostazioni dell'app Android e del sito web: il Gist privato viene creato e collegato automaticamente.

Licenza MIT.