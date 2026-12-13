# Strand TV enhancement roadmap

Priorities for the kids' app, most valuable first. The daily improvement agent takes one small item per run from the top
of this list; finished items move to the changelog. Always: Urdu, English and Arabic content, content from the
Dawateislami family of channels, and **Quranic words and phrases written in Arabic script, never Latin letters**
(`dist/arabic.js` enforces it, `node scripts/check-catalog.mjs` checks it).

## 1. Safe for kids, easy for parents
- **Parent gate and kids mode.** Hide Studio, Library editing and profile deletion behind a parent check (hold a button or a simple sum). Kids mode is the default on phones and TVs.
- **Screen-time limits.** Daily watch limit and bedtime per child profile, with a friendly "time to rest" screen.
- **Nothing outside the library.** The player stays on youtube-nocookie with related videos off; add a report-a-video button that queues the title for review.

## 2. Learning, not just watching
- **Arabic alphabet and harakat lessons**, as short interactive cards with audio.
- **Dua, kalima and surah of the day**, with the Arabic text shown large and the video alongside. Quranic text must come from a verified source such as the Tanzil dataset, never typed from memory, and be reviewed before release.
- **Stars and stickers.** Reward finishing a video or a lesson; show a weekly sticker book.

## 3. Personal profiles
- Avatar, age band and favourites per child; **continue watching** with resume on direct files; watch history parents can clear.
- A **language switch** (Urdu, English, Arabic) that filters shelves, and an interface that can run right-to-left.

## 4. Discover like a TV app
- ~~Horizontal shelf rows~~ shipped in 1.15.0 (Latest, Most watched, Today's picks, Quran & duas, Nasheeds). Still to do: focus scaling and D-pad row navigation for Android TV, a "Continue watching" row, and "New for you" per profile.
- **Search**, including voice search, and "More like this" after a video ends.
- Android TV launcher banner polish; a Play Store listing through a Trusted Web Activity so no APK sideloading is needed on Android.

## 5. Offline and background
- **Download over Wi-Fi only** and auto-download the next episode.
- Audio-only and background play for nasheeds and Quran recitation (direct files).
- Web push for new episodes on installed apps (Android, and iOS 16.4+).

## 6. Catalogue health
- Weekly GitHub Action that runs `node scripts/check-catalog.mjs --online` and opens an issue listing removed or private videos.
- After every sync run `node scripts/fetch-stats.mjs --missing`. It fills `dist/kids-stats.js` (publish date and views) that drives the Latest and Most watched shelves, and CI fails if under 90% of titles have stats. Refresh all view counts monthly with `node scripts/fetch-stats.mjs --slow`.
- Keep the daily sync (`scripts/sync-catalog.mjs`) honest: kid-appropriate only, no lectures, Q&A, live streams or promos.
- Split the catalogue into per-shelf JSON that loads on demand once it passes about 1,500 titles.

## 7. Quality
- Playwright end-to-end tests in CI for the splash, Spotlight, install prompts and the player.
- Lighthouse PWA, performance and accessibility budgets; iOS splash images; keyboard and remote focus audit.
- Real-device checklist after each release: Android phone install, iPhone Add to Home Screen, Android TV remote.
