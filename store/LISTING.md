# Store listings

Everything to paste into the Chrome Web Store and Microsoft Edge Add-ons, field by field. The images are in [images/](images/) and are redrawn by `swift scripts/make_store_images.swift`. The upload is the same zip as the GitHub release (`npm run package`, or the `couchwise-x.y.z.zip` attached to a release).

## Both stores

**Name** (from the manifest): Couchwise: Ratings and Picks

**Category:** Entertainment

**Language:** English

**Privacy policy URL:** https://github.com/AnamFathima7323/couchwise/blob/main/PRIVACY.md

**Website / homepage:** https://github.com/AnamFathima7323/couchwise

**Support URL:** https://github.com/AnamFathima7323/couchwise/issues

**Contact email:** a separate address made for this, not a personal or work one. Both stores show it publicly.

**Short description** (Chrome shows the manifest's, 126 of 132 characters; paste the same into Edge):

> What is on Netflix in your country, with IMDb and Rotten Tomatoes scores, episode ratings, filters and picks for each profile.

**Description** (both stores; Chrome allows 16,000 characters, Edge 250 to 10,000):

```
Stop scrolling and checking IMDb in another tab. Couchwise opens its own page with everything streaming on Netflix in your country, and the information you would otherwise look up one title at a time.

WHAT YOU GET
- IMDb and Rotten Tomatoes scores on every title, plus Metacritic and awards in the details.
- Filters for mood, genre, language, show or film, and minimum rating, with one click to clear them. Sort by IMDb rating, Rotten Tomatoes, popularity or newest.
- Moods that mean something: a title is "Mind-bending" because it is tagged with a plot twist or a time loop, not just because it is fantasy.
- Episode ratings: every episode of every season in one grid, with season averages and the best episode, so you know if a show falls off before you commit.
- Personal picks for each profile: import a Netflix profile's viewing history (the file Netflix lets you download) and Couchwise ranks titles by how well they fit that profile and says why ("because you watched X and Y"). A slider moves the ranking between your own taste and public ratings.
- Search any film or show, on Netflix in your country or not.
- More ratings for Korean, other Asian and Indian titles: links to MyDramaList, Naver, Watcha Pedia, MocTale and Letterboxd.

PRIVATE BY DESIGN
- No account, no server, no analytics, no tracking.
- Your history, profiles and keys stay in your browser.
- Couchwise never runs on netflix.com and never touches your Netflix account. Your history comes only from the file you download from Netflix and choose to import.

SET UP ONCE (ABOUT FIVE MINUTES)
Couchwise uses two free services, TMDB and OMDb, and each person uses their own free key. The settings page walks you through getting both. This is what keeps Couchwise free, with no middleman.

FREE AND OPEN SOURCE
MIT licensed. Code, issues and the full privacy policy: github.com/AnamFathima7323/couchwise

Couchwise is an independent project, not affiliated with, endorsed by or connected to Netflix, IMDb, Rotten Tomatoes, Metacritic, OMDb, TMDB or JustWatch. This product uses the TMDB API but is not endorsed or certified by TMDB. Streaming availability comes from JustWatch, via TMDB.
```

## Images

| File | Size | Chrome Web Store | Edge Add-ons |
| --- | --- | --- | --- |
| Store icon (in the zip, `extension/icons/icon-128.png`) | 128x128 | Store icon (required) | from the zip |
| `images/logo-300.png` | 300x300 | not used | Extension logo (required) |
| `images/promo-small-440x280.png` | 440x280 | Small promo tile (required) | Small promotional tile (required) |
| `images/promo-marquee-1400x560.png` | 1400x560 | Marquee promo tile (optional) | Large promotional tile (optional) |
| `images/screenshot-1.png` to `screenshot-4.png` | 1280x800 | Screenshots, in this order (at least one) | Screenshots, in this order |

Screenshot captions, in order: real ratings and episode grid; picks for each profile; title details; private by design. The name and country are blurred in all of them.

## Chrome Web Store: Privacy practices tab

**Single purpose:**

> Couchwise shows what is streaming on Netflix in the user's country on its own extension page, with IMDb and Rotten Tomatoes scores, episode ratings, filters and personal picks built from a viewing-history file the user imports.

**Permission justifications:**

- `storage`: Keeps the user's API keys, country, imported viewing histories, the taste profiles built from them, cached scores and the catalogue, all locally in chrome.storage.local.
- `unlimitedStorage`: A long viewing history plus the catalogue of several thousand titles and cached scores can be larger than Chrome's default 10 MB quota.
- Host permission `https://api.themoviedb.org/*`: Reads what is streaming on Netflix in the user's country, title details, posters, search results and recommendations from TMDB, with the user's own key.
- Host permission `https://www.omdbapi.com/*`: Reads IMDb, Rotten Tomatoes and Metacritic scores and episode ratings from OMDb, with the user's own key.

**Remote code:** No, I am not using remote code. (All scripts are in the package; the extension only fetches JSON data.)

**Data usage.** The developer collects nothing: there is no server, and nothing is sent anywhere except the two lookups below, made from the user's own browser with the user's own keys, as the privacy policy explains. When the form asks what the item handles, the honest answers are:

- Personally identifiable information, health, financial, authentication, personal communications, location, web history, user activity, website content: not collected. Country is a setting the user picks, sent to TMDB only to list what streams there.
- The API keys the user pastes are stored locally and sent only to their own service (TMDB or OMDb). If the form treats these as "authentication information", tick it and say: stored locally, sent only to the service that issued it.
- Viewing-history titles: stored locally; title names are sent to TMDB's search to match them, nothing else. If the reviewer or the form counts this as "user activity", tick it with that explanation rather than leave it unsaid.

Tick all three certifications: not sold to third parties; not used or transferred for purposes unrelated to the single purpose; not used to determine creditworthiness or for lending.

## Edge Add-ons: extra fields

**Notes for certification** (seen only by Microsoft's testers):

> To test: open the extension's options page (it opens on install), add a free TMDB key (themoviedb.org/settings/api) and a free OMDb key (omdbapi.com/apikey.aspx), choose a country, press "Save and test", then press "Open Couchwise". Personal picks are optional: they need a NetflixViewingHistory.csv file, which any Netflix account can download from Account, Profiles, Watch history, Download all. The extension makes no requests to Netflix and runs on no website.

**Search terms** (Edge allows up to 7):

> Netflix ratings, IMDb, Rotten Tomatoes, episode ratings, what to watch, TV show ratings, movie ratings

**Mature content:** No.

## Before each submission

1. Bump `version` in `extension/manifest.json` and `package.json`, tag `vX.Y.Z`; the release workflow builds the zip.
2. `npm test` and the full sweep pass (the couchwise-reviewer agent runs both).
3. Upload that release's zip to both stores; the listing text above rarely needs changing.
