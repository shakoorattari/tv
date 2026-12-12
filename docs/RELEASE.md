# Build, publish and recover Strand TV

The public GitHub repository is the source of truth. Production is the project site at **https://shakoorattari.com/tv/**. The Pages environment permits deployments from main. All paths in the web release must work under the /tv/ prefix. [Workflow](../.github/workflows/deploy.yml) · [Production APK](https://shakoorattari.com/tv/strand-tv.apk)

```mermaid
flowchart LR
  PR[Pull request] --> Check[Check client JS and build and lint Android]
  Check --> Preview[Debug preview artifact]
  PR --> Review[Owner approval and merge]
  Review --> Main[Push to main]
  Main --> Build[Build site and unsigned APK]
  Build --> Sign[Sign and verify in github-pages environment]
  Sign --> Publish[Publish site and APK together]
```

## Normal release

1. Open a feature branch and PR against main. CODEOWNERS assigns the entire repository to @shakoorattari. Protection applies to administrators and dismisses approvals after new commits. Keep the PR author separate from the approving owner. GitHub may also require a separate approval to start CI.
2. Review client syntax checks, Gradle debug and release builds and Android lint. A successful PR build uploads the preview APK under the artifact name `strand-tv-preview`. Its application ID ends in `.preview`. Use the production package for release upgrade testing.
3. After approval and merge, the push to main rebuilds, stages static assets and uploads the unsigned APK with the site as `release-inputs`. The deploy job signs the APK and runs `apksigner verify` before publishing the Pages artifact.
4. Open the production footer, follow the APK download, check the archive and verify its signer. Record the workflow run and test on a physical TV.

## Staging: test before production

Staging is a full second copy of the web app and the Android app, published beside production. Nothing in it can touch production data.

```mermaid
flowchart LR
  Feature[Feature branch] -->|PR| Staging[staging branch]
  Staging -->|push| Dispatch[staging.yml runs deploy.yml on main]
  Dispatch --> Site[Site at /tv/staging/ and APK strand-tv-staging.apk]
  Site --> Test[Test on phone, iPhone and TV]
  Test -->|PR, owner approval| Main[main, production]
```

| | Production | Staging |
|---|---|---|
| Web | https://shakoorattari.com/tv/ | https://shakoorattari.com/tv/staging/ |
| Android app | `com.shakoorattari.strandtv`, "Strand TV", `/tv/strand-tv.apk` | `com.shakoorattari.strandtv.staging`, "Strand TV Staging", `/tv/staging/strand-tv-staging.apk` |
| iPhone and iPad | Add to Home Screen from /tv/ | Add to Home Screen from /tv/staging/ (amber "Strand Staging" icon name) |
| Saved data | `strand.*` keys | `staging:strand.*` keys, a separate service worker scope, no Firebase, relay or API key |
| Updates | production `version.json` | staging `version.json` only, so a staging app never installs the production APK |

**Flow.** Create the `staging` branch from main once (`git push origin main:staging`). Open feature PRs against `staging` as well as, or instead of, main. Each push to `staging` runs [staging.yml](../.github/workflows/staging.yml), which dispatches the deploy workflow on main (GitHub Pages and the `github-pages` environment accept deploys from main only). That run builds production from main and staging from the `staging` branch into one site. When staging looks right, open a PR from `staging` to main for owner approval. Every production deploy also republishes the current staging build, so the two never overwrite each other.

**Staging app.** `gradle -PstrandEnv=staging :app:assembleRelease` builds it locally. It is signed with the public, test-only `android/app/staging.keystore` (password `strandstaging`) so staging builds can update each other. It is not a trust anchor: never reuse it for production. Install the APK from the staging site's footer path or the workflow's `staging-site` artifact. It installs beside the production app; the `strandtv-staging://open` link opens it.

**Limits.** A staging failure never blocks production (the `stage` job is best effort). The workflow files themselves are read from main, so a change to them is tested only after it merges. Staging shares the production domain, so keep secrets out of it.

## Versions and changelog

The web app and the Android app have separate [semantic versions](https://semver.org/). Both live in [`dist/changelog.json`](../dist/changelog.json), newest release first. It is the only place to change them:

- The web app shows the file on its **About** page, and the first entry is the running web version. CI stamps it into `config.js` with the build commit.
- Gradle reads the first Android entry as `versionName`. `versionCode` is `100 + commits touching android/`, so it rises only when Android code changes. The offset keeps it above the run-number codes (up to 28) that earlier builds used. Keep it increasing.
- `version.json` publishes the Android version, its notes, the APK checksum and size. The app's update dialog shows those notes.
- After an update, each device shows **What's new** once, covering the releases since it last opened Strand TV.

Every pull request that changes `dist/` needs a new web entry. Every pull request that changes `android/` needs a new Android entry. Write changes for viewers, not developers. Use a patch version for fixes, a minor version for new features and a major version for breaking changes. CI runs `node scripts/check-changelog.mjs origin/main` and fails without the bump. Run it locally before pushing.

## Configuration

| Setting | Purpose |
|---|---|
| Environment secrets `TV_KEYSTORE`, `TV_KEY_PASSWORD` | Base64 PKCS#12 and its password. Alias `strandtv`. Used by the deploy job in the restricted `github-pages` environment. |
| Actions repository secret `STRAND_YOUTUBE_API_KEY` | Optional browser key for channel updates and title and description lookup. Restrict to the YouTube Data API and intended HTTP referrers because it ships to the client. |
| Repository variable `STRAND_FIREBASE_CONFIG` | Public Firebase Web SDK configuration written into the site build. Firestore Security Rules enforce data access. |
| Repository variable `STRAND_GOOGLE_CLIENT_ID` | Public OAuth Web client ID compiled into the Android build as its fixed Google sign-in audience. OAuth client secrets stay out of these variables and the release. |
| Signing backup | The maintainer holds the original release identity in the checkout’s ignored `.android-signing/` directory. Keep a protected recoverable copy. Never commit the keystore, private key or password. |

The first verified release certificate has SHA-256 fingerprint `8F:08:46:FE:1A:68:9E:12:AC:AA:B1:B3:82:DA:83:69:13:02:15:A7:AD:14:2D:33:1A:DC:C3:A0:5C:67:73:E4`. Use Android SDK Build Tools to compare the public signer locally:

```sh
apksigner verify --verbose --print-certs strand-tv.apk
```

## When a release fails

- **Gradle fails before compilation with HTTP 429.** Identify the missing dependency and repository. Check that both repository blocks in `android/settings.gradle` retain Google’s Maven Central mirror. Retry transient fetch failures once the dependency endpoint responds.
- **Build succeeded, signing failed.** Inspect the first apksigner error and check the environment secret names. A missing or malformed keystore can fail during PKCS#12 parsing. Restore the original identity and password through the environment’s secret settings. Retry the failed deployment while its build artifact remains available.
- **Pages succeeded but the installer looks stale.** Verify the deployed commit, resolve the footer link on the production domain, download the APK and compare its signing certificate. An installed preview package uses a separate ID.
- **A published change needs rollback.** Revert the faulty change through a reviewed PR and publish from main again. Preserve the production signer and increasing version code for Android updates. Restore or migrate Firestore records separately if a data change was involved.
