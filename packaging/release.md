# Releasing WM Pass

Every app is in one GitHub release. A tag named `v<version>` runs `.github/workflows/release.yml`, which
builds them all and makes a draft. If any build fails, there is no draft.

## Before the tag

1. Set the same version in `Cargo.toml`, `desktop/src-tauri/tauri.conf.json`, `extension/manifest.json`
   and both Android apps' `versionName`, and raise both `versionCode`s. `node scripts/release.mjs version`
   checks that the versions agree, and the workflow also compares them with the tag.
2. Wait for CI to pass on the commit.
3. To try the whole build first, run the Release workflow by hand. It builds and checks everything, but
   Mozilla signs nothing and no release is made. The files stay on the run's page for a week.

Push one tag at a time: GitHub starts no workflows when more than three are pushed together.

## What a release contains

- macOS: a universal `.dmg`, and an `.app.tar.gz` for the updater
- Windows: an NSIS installer and an `.msi`
- Linux: `.deb`, `.rpm` and `.AppImage`
- Android: an APK for phones and one for watches
- Browsers: a zip for Chrome and one for Firefox, and an `.xpi` when Mozilla signed the Firefox build
- Terminal: one archive each for macOS (Apple silicon and Intel), Windows, and Linux (x86_64 and arm64)
- `latest.json`, the desktop updater's manifest
- A `.sig` next to every updater file, and `SHA256SUMS` over everything

`node scripts/release.mjs pack <folder>` checks the files before the draft is made. It stops if one is
missing or unexpected, or if the updater would refuse a signature. Then it writes `latest.json` and
`SHA256SUMS`. A new kind of download has to be added to the list in that script.

## After the workflow finishes

1. Write the release notes and publish the draft as the latest release. The desktop app reads
   `releases/latest/download/latest.json`, so **a latest release without that file stops desktop updates**.
   Its links name the `v<version>` tag, so they work only once the release is public.
2. Homebrew: `packaging/homebrew/stamp.py <version> <sha256 of the dmg>`, then push the cask to the tap.
3. AUR: `packaging/aur/stamp.py --version <version> --assets <folder of downloads>`, then push the
   `wm-pass-bin` folder to `ssh://aur@aur.archlinux.org/wm-pass-bin.git`.

## Signing

Desktop builds carry no Apple or Windows certificate, so Gatekeeper and SmartScreen warn on the first
launch. The terminal app has none either. Desktop updates are signed with minisign instead. The public
key is in `tauri.conf.json`, and the app refuses an update that does not verify against it.

The private key is at `~/.config/wm-pass/updater.key` on the maintainer's machine, and goes into the
GitHub secret `TAURI_SIGNING_PRIVATE_KEY`. **Losing it ends updates for every installed copy**: they
would have to be reinstalled by hand. Keep a backup somewhere other than this computer.

Both Android apps are signed with the key WM Keyboard uses. The watch finds the phone app by its
certificate, so the workflow stops if the two APKs differ. It needs four GitHub secrets, named as in
WM Keyboard's repository: `KEYSTORE_BASE64`, `RELEASE_STORE_PASSWORD`, `RELEASE_KEY_ALIAS` and
`RELEASE_KEY_PASSWORD`. An update installs over an earlier version only if the same key signed both.

The workflow stops before building if one of those five secrets is missing.

Mozilla signs the Firefox build when the `AMO_JWT_ISSUER` and `AMO_JWT_SECRET` secrets are set, and signs
each version only once. The workflow asks for it after every app is built. If making the draft fails
after that, run only the failed jobs again.

## The relay program

`wm-pass-host` is what the browser starts for the extension. `scripts/build-host.mjs` builds it during
the Tauri build, and Tauri puts it beside the app. A release build stops with an error if only the empty
stand-in from `build.rs` is there. A universal Mac build needs the relay for each half and for both.
