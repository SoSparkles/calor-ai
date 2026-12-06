package app.deficit

import android.content.Context
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

object SecureCredentials {
    private const val FILE_NAME = "calorai_secure_credentials"

    fun load(context: Context): Pair<String, String> {
        val prefs = prefs(context)
        return prefs.getString("api_key", "")!! to prefs.getString("github_pat", "")!!
    }

    fun save(context: Context, apiKey: String, githubPat: String) {
        prefs(context).edit()
            .putString("api_key", apiKey)
            .putString("github_pat", githubPat)
            .apply()
    }

    private fun prefs(context: Context) = EncryptedSharedPreferences.create(
        context,
        FILE_NAME,
        MasterKey.Builder(context).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build(),
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
    )
}
