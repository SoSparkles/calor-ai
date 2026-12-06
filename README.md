# Deficit (Android)

App Android nativa (Kotlin + Jetpack Compose) open source per gestire il deficit calorico. Descrivi cosa hai mangiato e un modello IA stima calorie e macro.

## IA
Nelle impostazioni inserisci **token**, **modello** ed eventualmente l’**endpoint**. Di default è Groq (`https://api.groq.com/openai/v1/chat/completions`); va bene qualsiasi servizio compatibile con le API OpenAI. Il token resta nelle preferenze private dell’app sul tuo telefono.

## Ottenere l’APK
- **GitHub Actions**: a ogni push su `main` il workflow *Build APK* compila l’app. Scarica `deficit-debug-apk` dalla pagina *Actions → ultima esecuzione → Artifacts*, poi installa l’APK sul telefono (consenti l’installazione da fonti sconosciute).
- **Android Studio**: apri la cartella, attendi la sincronizzazione Gradle e premi Run.

Le stime IA sono approssimative. Il fabbisogno usa la formula di Mifflin-St Jeor. L’app non sostituisce il parere di un medico o di un dietista.

Licenza MIT.
