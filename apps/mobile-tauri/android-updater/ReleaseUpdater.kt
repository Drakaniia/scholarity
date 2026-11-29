@file:Suppress("DEPRECATION") // Int PackageManager flags also work on pre-33 devices.

package ph.edu.cmu.scholarity

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import androidx.core.content.FileProvider
import org.json.JSONArray
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.lang.ref.WeakReference
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.Executors
import javax.net.ssl.HttpsURLConnection

/** Call from the activity's main-thread lifecycle callbacks. No Activity is retained by the worker. */
class ReleaseUpdater(private val activity: Activity) {
    fun onResume() {
        foreground = WeakReference(this)
        tick()
    }

    fun onPause() {
        if (foreground.get() === this) {
            foreground.clear()
            main.removeCallbacks(timer)
        }
    }

    private fun tick() {
        if (foreground.get() !== this || activity.isFinishing || activity.isDestroyed) return
        main.removeCallbacks(timer)
        if (busy) return
        val app = activity.applicationContext
        val apk = ready
        if (apk != null && apk.isFile) {
            val needsPermission = Build.VERSION.SDK_INT >= 26 && !app.packageManager.canRequestPackageInstalls()
            // Separate cooldowns: granting permission should immediately open the installer;
            // backing out of either Android screen must not immediately reopen it.
            val key = (if (needsPermission) "permission:" else "install:") + apk.name
            val prefs = app.getSharedPreferences("release-updater", Context.MODE_PRIVATE)
            val age = System.currentTimeMillis() - prefs.getLong(key, 0L)
            if (age !in 0 until PROMPT_INTERVAL) {
                try {
                    val intent = if (needsPermission) {
                        Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${app.packageName}"))
                    } else {
                        val uri = FileProvider.getUriForFile(app, "${app.packageName}.updates", apk)
                        Intent(Intent.ACTION_INSTALL_PACKAGE, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                    activity.startActivity(intent)
                    prefs.edit().putLong(key, System.currentTimeMillis()).apply()
                    return // Returning from Settings/installer triggers onResume.
                } catch (e: RuntimeException) {
                    Log.w(TAG, "Cannot open update confirmation", e)
                    ready = null
                    nextCheck = SystemClock.elapsedRealtime() + RETRY
                }
            } else {
                // Keep checking releases so a declined update does not mask a newer one.
                main.postDelayed(timer, PROMPT_INTERVAL - age)
            }
        } else if (apk != null) {
            ready = null // Android may reclaim cache files.
            nextCheck = 0
        }
        val delay = nextCheck - SystemClock.elapsedRealtime()
        if (delay > 0) {
            main.postDelayed(timer, delay)
            return
        }
        busy = true
        worker.execute {
            var failed = false
            val candidate = try {
                prepare(app)
            } catch (e: Exception) {
                Log.w(TAG, "Update check failed; will retry", e)
                failed = true
                null
            }
            main.post {
                ready = candidate
                nextCheck = SystemClock.elapsedRealtime() + if (failed) RETRY else CHECK_INTERVAL
                busy = false
                foreground.get()?.tick()
            }
        }
    }

    private companion object {
        const val TAG = "ReleaseUpdater"
        const val REPO = "Drakaniia/scholarity"
        const val RETRY = 15 * 60_000L
        const val CHECK_INTERVAL = 6 * 60 * 60_000L
        const val PROMPT_INTERVAL = 24 * 60 * 60_000L
        const val APK_LIMIT = 512L * 1024 * 1024
        val main = Handler(Looper.getMainLooper())
        val worker = Executors.newSingleThreadExecutor()
        var foreground = WeakReference<ReleaseUpdater>(null)
        val timer = Runnable { foreground.get()?.tick() }
        var ready: File? = null
        var busy = false
        var nextCheck = 0L
        val versionPattern = Regex("[0-9]+\\.[0-9]+\\.[0-9]+")
        val sha256Pattern = Regex("sha256:[0-9a-f]{64}")

        // Compare decimal components, not tags, publication dates or lexicographic versions.
        fun compareVersions(a: String, b: String): Int {
            val parts = a.split('.').zip(b.split('.'))
            for ((x, y) in parts) {
                val l = x.trimStart('0'); val r = y.trimStart('0')
                val cmp = if (l.length != r.length) l.length.compareTo(r.length) else l.compareTo(r)
                if (cmp != 0) return cmp
            }
            return 0
        }

        data class Asset(val version: String, val name: String, val size: Long, val digest: String?, val url: String)

        fun findAsset(installed: String): Asset? {
            var best: Asset? = null
            // Bound metadata traffic even for repositories with very long histories.
            for (page in 1..4) {
                val body = ByteArrayOutputStream()
                fetch("https://api.github.com/repos/$REPO/releases?per_page=25&page=$page", false) {
                    copyBounded(it, body, 4L * 1024 * 1024)
                }
                val releases = JSONArray(body.toString("UTF-8"))
                for (i in 0 until releases.length()) {
                    val release = releases.getJSONObject(i)
                    if (release.getBoolean("draft") || release.getBoolean("prerelease")) continue
                    val tag = release.getString("tag_name")
                    if (!tag.startsWith("mobile-v")) continue
                    val version = tag.removePrefix("mobile-v")
                    if (!versionPattern.matches(version) || compareVersions(version, best?.version ?: installed) <= 0) continue
                    val name = "Scholarity-$version-android.apk"
                    val url = "https://github.com/$REPO/releases/download/$tag/$name"
                    val assets = release.getJSONArray("assets")
                    for (j in 0 until assets.length()) {
                        val asset = assets.getJSONObject(j)
                        if (asset.getString("name") != name || asset.optString("state") != "uploaded" ||
                            asset.getString("browser_download_url") != url) continue
                        val size = asset.getLong("size")
                        if (size !in 1..APK_LIMIT) continue
                        val digest = if (asset.isNull("digest")) null else asset.getString("digest")
                        require(digest == null || sha256Pattern.matches(digest)) { "Invalid release digest" }
                        best = Asset(version, name, size, digest, url)
                        break
                    }
                }
                if (releases.length() < 25) break
            }
            return best
        }

        fun prepare(app: Context): File? {
            val pm = app.packageManager
            val flags = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
            val installed = pm.getPackageInfo(app.packageName, flags)
            val version = installed.versionName ?: return null
            if (!versionPattern.matches(version)) return null
            val dir = File(app.cacheDir, "updates")
            check(dir.isDirectory || dir.mkdirs())
            val asset = findAsset(version)
            dir.listFiles()?.filter { it.name.startsWith("Scholarity-") && it.name.endsWith("-android.apk") && it.name != asset?.name }
                ?.forEach { it.delete() }
            if (asset == null) return null
            val file = File(dir, asset.name)
            if (file.exists()) {
                if (runCatching { verify(pm, installed, flags, asset, file) }.isSuccess) return file
                check(file.delete()) { "Cannot remove invalid cached APK" }
            }
            // Older Android archive parsers require an .apk suffix, even for staging.
            val partial = File(dir, "download.part.apk")
            try {
                partial.outputStream().use { out -> fetch(asset.url, true) { copyBounded(it, out, asset.size) } }
                verify(pm, installed, flags, asset, partial)
                check(partial.renameTo(file)) { "Cannot publish verified APK" }
                return file
            } finally {
                partial.delete()
            }
        }

        fun verify(pm: PackageManager, installed: PackageInfo, flags: Int, asset: Asset, file: File) {
            require(file.length() == asset.size) { "Incomplete APK" }
            if (asset.digest != null) {
                val hash = MessageDigest.getInstance("SHA-256")
                file.inputStream().buffered().use { input ->
                    val buf = ByteArray(65536)
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        hash.update(buf, 0, n)
                    }
                }
                require("sha256:" + hash.digest().joinToString("") { "%02x".format(it) } == asset.digest) { "APK digest mismatch" }
            }
            val candidate = requireNotNull(pm.getPackageArchiveInfo(file.absolutePath, flags)) { "Invalid APK" }
            require(candidate.packageName == installed.packageName && candidate.versionName == asset.version &&
                compareVersions(asset.version, requireNotNull(installed.versionName)) > 0 && code(candidate) >= code(installed)) { "Unexpected package or version" }
            val trusted = signers(installed)
            require(trusted.isNotEmpty() && trusted == signers(candidate)) { "APK signer mismatch" }
        }

        fun code(info: PackageInfo): Long = if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else info.versionCode.toLong()
        fun signers(info: PackageInfo) = (if (Build.VERSION.SDK_INT >= 28) info.signingInfo?.apkContentsSigners else info.signatures).orEmpty().toSet()

        fun copyBounded(input: InputStream, out: OutputStream, limit: Long) {
            val buf = ByteArray(65536)
            var total = 0L
            while (true) {
                val n = input.read(buf)
                if (n < 0) break
                total += n
                require(total <= limit) { "Response exceeds size limit" }
                out.write(buf, 0, n)
            }
        }

        fun fetch(address: String, download: Boolean, consume: (InputStream) -> Unit) {
            var url = URL(address)
            repeat(6) {
                val host = url.host
                require(url.protocol == "https" && url.userInfo == null && url.port in setOf(-1, 443) &&
                    (if (download) host in setOf("github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com")
                     else host == "api.github.com")) { "Untrusted release redirect" }
                val conn = url.openConnection() as HttpsURLConnection
                try {
                    conn.instanceFollowRedirects = false
                    conn.connectTimeout = 15_000
                    conn.readTimeout = 30_000
                    conn.setRequestProperty("User-Agent", "Scholarity-Android-Updater")
                    conn.setRequestProperty("Accept", if (download) "application/octet-stream" else "application/vnd.github+json")
                    when (val status = conn.responseCode) {
                        200 -> { conn.inputStream.use(consume); return }
                        301, 302, 303, 307, 308 -> url = URL(url, requireNotNull(conn.getHeaderField("Location")))
                        else -> error("GitHub returned HTTP $status")
                    }
                } finally {
                    conn.disconnect()
                }
            }
            error("Too many release redirects")
        }
    }
}
