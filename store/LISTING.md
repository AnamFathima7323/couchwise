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

**Short description** (Chrome shows the manifest's, 127 of 132 characters; paste the same into Edge):

> What is streaming on Netflix and your other services, with IMDb and Rotten Tomatoes scores, episode ratings, filters and picks.

**Description** (both stores; Chrome allows 16,000 characters, Edge 250 to 10,000):

```
It's Saturday night. You're on the couch, snacks ready, scrolling through your streaming services. Something looks promising, but is it actually good? So you open another tab. IMDb rating. Rotten Tomatoes. A few reviews. Then the episode ratings, because you need to know if the show starts strong and ends strong, or falls apart in season 3. Is it even worth committing to?

Twenty minutes later, you give up and put on the same show you've already finished three times.

I know that pain. That's exactly why I built Couchwise.

Couchwise puts everything streaming on your services in one place, with the answers already there: IMDb and Rotten Tomatoes scores, episode ratings for every season, filters for your mood, and picks made for your taste. And when you still can't choose, press Surprise me. It's free, it's private, and it works with Netflix, Prime Video, Disney+, Shahid, JioHotstar and whatever else streams where you live.

WHAT YOU GET
- Your services only: tick the ones you have and only those are downloaded. Each title says where it streams, and a Service filter narrows the list.
- IMDb and Rotten Tomatoes scores on every title, plus Metacritic and awards in the details.
- Filters for mood, genre, language, year, show or film, and minimum rating, with one click to clear them. Pick a decade, the last few years, or any range of years. Sort by IMDb rating, Rotten Tomatoes, popularity or newest.
- Moods that mean something: a title is "Mind-bending" because it is tagged with a plot twist or a time loop, not just because it is fantasy.
- Episode ratings: every episode of every season in one grid, with season averages and the best episode, so you know if a show falls off before you commit.
- Personal picks for each profile: import a Netflix profile's viewing history (the file Netflix lets you download) and Couchwise ranks titles on all your services by how well they fit that profile and says why ("because you watched X and Y"). A slider moves the ranking between your own taste and public ratings.
- My list: tap the heart on anything you want to watch later, and find it all in one place.
- Surprise me, for when you cannot decide: one well-rated title you have not seen, picked for your taste and your filters, with a short note on why it is worth watching.
- Search any film or show, on your services or not, with a "Where to watch" link for every title.
- More ratings for Korean, other Asian and Indian titles: links to MyDramaList, Naver, Watcha Pedia, MocTale and Letterboxd.

PRIVATE BY DESIGN
- No account, no server, no analytics, no tracking.
- Your history, profiles and keys stay in your browser.
- Couchwise never runs on netflix.com or any streaming site, and never touches your accounts. Your history comes only from the file you download from Netflix and choose to import.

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

> Couchwise shows what is streaming on the user's chosen services (Netflix and others) in their country on its own extension page, with IMDb and Rotten Tomatoes scores, episode ratings, filters and personal picks built from a viewing-history file the user imports.

**Permission justifications:**

- `storage`: Keeps the user's API keys, country, imported viewing histories, the taste profiles built from them, cached scores and the catalogue, all locally in chrome.storage.local.
- `unlimitedStorage`: A long viewing history plus the catalogue of several thousand titles and cached scores can be larger than Chrome's default 10 MB quota.
- Host permission `https://api.themoviedb.org/*`: Reads the streaming services in the user's country and what is on the ones they tick, title details, posters, search results and recommendations from TMDB, with the user's own key.
- Host permission `https://www.omdbapi.com/*`: Reads IMDb, Rotten Tomatoes and Metacritic scores and episode ratings from OMDb, with the user's own key.

**Remote code:** No, I am not using remote code. (All scripts are in the package; the extension only fetches JSON data.)

**Data usage.** The developer collects nothing: there is no server, and nothing is sent anywhere except the two lookups below, made from the user's own browser with the user's own keys, as the privacy policy explains. When the form asks what the item handles, the honest answers are:

- Personally identifiable information, health, financial, authentication, personal communications, location, web history, user activity, website content: not collected. Country is a setting the user picks, sent to TMDB only to list what streams there.
- The API keys the user pastes are stored locally and sent only to their own service (TMDB or OMDb). If the form treats these as "authentication information", tick it and say: stored locally, sent only to the service that issued it.
- Viewing-history titles: stored locally; title names are sent to TMDB's search to match them, nothing else. If the reviewer or the form counts this as "user activity", tick it with that explanation rather than leave it unsaid.

Tick all three certifications: not sold to third parties; not used or transferred for purposes unrelated to the single purpose; not used to determine creditworthiness or for lending.

## Edge Add-ons: extra fields

**Notes for certification** (seen only by Microsoft's testers):

> To test: open the extension's options page (it opens on install), add a free TMDB key (themoviedb.org/settings/api) and a free OMDb key (omdbapi.com/apikey.aspx), choose a country, press "Save and test", tick one or more streaming services in the list that appears, press "Save and test" again, then press "Open Couchwise". Personal picks are optional: they need a NetflixViewingHistory.csv file, which any Netflix account can download from Account, Profiles, Watch history, Download all. The extension makes no requests to Netflix and runs on no website.

**Search terms** (Edge allows up to 7):

> streaming ratings, IMDb, Rotten Tomatoes, Netflix, episode ratings, what to watch, where to watch

**Mature content:** No.

## Before each submission

1. Bump `version` in `extension/manifest.json` and `package.json`, tag `vX.Y.Z`; the release workflow builds the zip.
2. `npm test` and the full sweep pass (the couchwise-reviewer agent runs both).
3. Upload that release's zip to both stores; the listing text above rarely needs changing.
