# Android direct APK releases

The `mobile-vX.Y.Z` workflow regenerates `src-tauri/gen/android` with the workspace-locked Tauri CLI, tests the integration on a temporary copy, then applies it before building and signing the APK and AAB. Do not maintain updater code in the ignored `gen/` tree. From `apps/mobile-tauri`, the equivalent integration commands are:

```sh
pnpm exec tauri android init --ci --skip-targets-install
python3 -B android-updater/test_integration.py
python3 android-updater/integrate.py
```

Run the last command after regeneration or after changing `ReleaseUpdater.kt`, and before `pnpm exec tauri android build`. It is safe to repeat. Existing Tauri startup and lifecycle behavior is retained: the updater receives resume after Tauri and pause before Tauri. Its dedicated, non-exported AndroidX FileProvider (`${applicationId}.updates`) grants temporary URI access to files under `cacheDir/updates/` only; Tauri's default provider is unchanged.

For a device upgrade, install the older **direct APK**, then publish a newer `Scholarity-X.Y.Z-android.apk` with the same application ID and signing key and a higher version code. Android requires explicit user approval to install; Android 8+ may first require allowing installs from this app in Settings. A clean-install sign-in smoke test is not a test of that two-version upgrade. Never substitute the `.aab` for the installable `.apk`.

Both outputs in this workflow include `REQUEST_INSTALL_PACKAGES`. For a Play Store distribution, use a separate build that omits this integration and relies on Play updates; Play restricts this permission. An APK signed by the direct-release key cannot update a Play installation signed by a different key.
