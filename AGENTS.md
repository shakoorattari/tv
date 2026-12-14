# AGENTS.md: working on Strand TV

Read this before changing anything, whether you are a person or an AI agent. It holds the project's standing decisions,
the engineering standards and the testing plan that must pass **before you push or open a pull request**.
Background and history: [README](README.md) · [Development guide](docs/DEVELOPMENT.md) · [Release and recovery](docs/RELEASE.md) ·
[Project memory](docs/PROJECT-MEMORY.md) · [Roadmap](docs/ROADMAP.md) · [Real-device checklist](docs/DEVICE-TEST.md).

## What this is

Strand TV is a kids' video library: Islamic cartoons, Quran and Arabic learning, nasheeds and stories in Urdu, English and
Arabic, mostly from the Dawateislami family of YouTube channels. It runs as an installable web app (phones, iPhone, desktop)
and as an Android app that wraps the same site for Android TV, phones and Android Auto. Production: https://shakoorattari.com/tv/.

| Path | What lives there |
|---|---|
| `dist/` | The whole web app. Plain HTML, CSS and JavaScript, served as is (no build step). `index.html` loads one script per feature. |
| `dist/kids-catalog.js` | The bundled catalogue (one entry per video). |
| `dist/catalog.js` | Builds the shared catalogue from three layers: bundle, imported channel uploads, admin changes. |
| `android/` | The Android app (Java): WebView shell, native Media3 player, Android Auto media and car-video services. |
| `scripts/` | Catalogue tools, scheduled jobs, unit tests (`*.test.mjs`) and `preflight.mjs`. |
| `.github/workflows/` | Deploy (build, sign, publish), staging, rules publishing and the scheduled jobs (channel sync, live check, stats, catalogue health). |
| `firestore.rules` | Who may read and write each Firestore document. Published automatically when changed on main. |
| `worker/` | Optional Cloudflare Worker for YouTube metadata and device sign-in. |

## Standing decisions (do not change without the owner)

1. **Titles and descriptions are shown exactly as on YouTube or as entered when added.** Never rewrite, transliterate,
   translate or "fix" words in them, in the app, the catalogue or any script. (An Arabic-script rewriter was removed in #42 for this reason.)
2. **Kids first.** Everything a child can reach must be suitable. The channel sync always applies `alwaysExclude` in
   `scripts/catalog-sources.json` (lectures, live streams, shorts and similar). Parent controls (PIN, daily limit, sleep timer,
   hiding live streams) must keep working; never add a way around them for children.
3. **Admins are hard-coded** in `dist/firebase.js` (`panelAdmins`) and `firestore.rules` (`isPanelAdmin`). Change both
   together; `scripts/community.test.mjs` checks they match. The owner chose hard-coding deliberately.
4. **One shared catalogue in layers.** Never copy the bundle into Firestore. Admin changes go to `catalog/overrides`, channel
   subscriptions to `catalog/channels`, imported uploads to `catalog/feed` (written only by the hourly job).
5. **Viewers' devices never call the YouTube Data API in a loop.** Anything that runs per viewer and repeats (live status,
   channel uploads) is done once by a scheduled job and published to Firestore. Quota is shared by everyone.
6. **YouTube plays only in YouTube's embedded player.** Never download YouTube media or play it in a native player.
   Direct files may use the native Media3 player on Android.
7. **Car video is parked-only by default.** The Android Auto video mode stays locked without location permission and a fresh,
   stationary GPS fix. The only bypass is the build flag `-PallowVideoWhileMoving=true`, for controlled testing; it must
   never be set in CI or releases, and such builds show a red "Driving lock off" label.
8. **No secrets in the repository.** Keys and service accounts live in GitHub secrets and variables. The public Firebase web
   config and the referrer-restricted browser key are injected at deploy time.

## Engineering standards

- **No frameworks, no npm dependencies, no bundler** for the app. A feature is a `'use strict'` module in its own file under
  `dist/`, exposing one global (`const Care = (() => { … })();`). Keep files small and focused.
- **Adding a script to `dist/`** means three places: a `<script defer>` tag in `index.html`, the `assets` list in `sw.js`
  and the versioned-file pattern in `sw.js`. `preflight.mjs` fails if they disagree.
- **Escape every value** put into HTML with `esc()`. Links from data must be `https:` only. Never use `innerHTML` with raw data.
- **Storage keys** are versioned and namespaced: `strand.<feature>.v<N>`. Per-viewer data is keyed by the active profile.
- **Firestore**: every new document or collection needs a rule in `firestore.rules` (reads and writes as narrow as possible,
  with shape checks) and a row in the tables in `docs/DEVELOPMENT.md`. Client writes go through transactions.
- **Remote control and accessibility**: every control is a real `<button>` or link, reachable with arrows and Enter, with a
  visible focus ring and an `aria-label` when it has no text.
- **Android**: Java, `minSdk 23`, `targetSdk 35`. Lint must pass: avoid APIs above API 23 without a version check (for example
  `Set.of`), and avoid Media3 APIs marked `@UnstableApi`. There is no Android SDK in most agent environments, so CI is the compiler.
- **Comments say why**, not what. Match the existing tone in user-facing text: short, friendly, plain English.
- **Scheduled jobs** (`scripts/*.mjs` run by workflows) support `--dry`, export their pure functions and have unit tests.

## Workflow

1. Branch from the latest `main`. One concern per pull request where practical.
2. Update `dist/changelog.json`: a new entry for **each platform whose code changed** (`web` for `dist/`, `android` for
   `android/`), newest first, semantic version, today's date. Users see these notes in the app.
3. Update the docs the change touches (`README.md`, `docs/DEVELOPMENT.md`, `android/README.md`, `docs/ROADMAP.md`).
4. Run the testing plan below. Then push and open the pull request against `main` (as a draft until it is ready).
5. `main` is protected: **@shakoorattari approves every merge**, and new commits dismiss earlier approvals. Never merge,
   approve or force-push on someone else's behalf. Resolve conflicts by merging `main` into the branch, not by rebasing a shared branch.
6. For anything a device must confirm (player, remote, Android, cars), test on staging first: merge into `staging`, which
   publishes https://shakoorattari.com/tv/staging/ and its own APK. See [Release docs](docs/RELEASE.md#staging-test-before-production).

## Testing plan

### Before every push and before opening a pull request

```sh
node scripts/preflight.mjs        # syntax, all unit tests, catalogue, changelog bumps, index.html and sw.js agree
```

It must end with "All web checks passed". If you added a feature with logic, add or extend a `scripts/*.test.mjs` test
(load browser modules with `node:vm`, as `scripts/care.test.mjs` does).

### For any visible or interactive change: browser smoke test

Serve the app and drive it with Playwright (installed in agent environments; never run `playwright install`):

```sh
python3 -m http.server 8099 --directory dist
```

Then open http://localhost:8099/ and check, with no errors in the console:

- the home page renders shelves and cards, and the change itself works with a mouse **and** with the arrow keys and Enter;
- a phone width (about 390 px) and a TV width (1280 to 1920 px) both look right;
- for player changes: open a video, play, pause, seek, next, close with Escape;
- for admin features: there is no Firebase sign-in locally, so stub `cloud` (see how `AdminCatalog.connect` takes a service)
  and confirm every change shows up for a viewer on Discover.

Take a screenshot of anything visual and look at it before calling it done.

### What CI checks on every pull request

The same web checks, plus Android debug and release builds and Android lint. A pull request is ready only when CI is green.
Do not skip, disable or weaken a check to get green.

### After merge

- Confirm the "Deploy to GitHub Pages" run succeeded and the site serves the new version
  (`https://shakoorattari.com/tv/changelog.json` shows it first). If `firestore.rules` changed, confirm "Publish Firestore rules" succeeded.
- New or changed scheduled jobs: run them once from the Actions tab ("Run workflow") and read the log.
- Releases that touch the player, Android or cars: work through [docs/DEVICE-TEST.md](docs/DEVICE-TEST.md) on real devices
  and note the device and versions.

## Definition of done

- [ ] `node scripts/preflight.mjs` passes, with tests added for new logic.
- [ ] Browser smoke test done for visible changes, screenshots checked, no console errors.
- [ ] Changelog entry per changed platform; docs updated.
- [ ] No standing decision above is broken; no secrets committed.
- [ ] Pull request describes what changed, what was verified, and what still needs a real device.
