# Couchwise

**Ratings and picks for what is on Netflix in your country.** A Chrome extension that opens its own page, listing every title streaming on Netflix where you live, with the information you would otherwise look up one title at a time:

- **IMDb and Rotten Tomatoes** scores on every title, plus Metacritic in the details.
- **Filters**: mood, genre, language, show or film, and minimum rating. Sort by rating, Rotten Tomatoes, popularity or newest.
- **Personal picks for each profile**: import a Netflix profile's viewing history, and Couchwise ranks titles by how well they fit that profile, saying why ("because you watched X and Y"). A slider moves the ranking between your own taste and public ratings.
- **Episode ratings**: every episode of every season in one grid, with season averages and the best episode.
- **Search** any film or show, on Netflix or not.
- **More ratings** for Korean, other Asian and Indian titles: links to MyDramaList, Naver, Watcha Pedia, MocTale and Letterboxd, opened only when you click them.

Everything runs in your browser. There is no server and no account, and your history, profiles and keys stay on your computer. Couchwise never runs on netflix.com; a "Watch on Netflix" button just opens Netflix's own search. See [PRIVACY.md](PRIVACY.md).

> Couchwise is an independent project, not affiliated with, endorsed by or connected to Netflix, IMDb, Rotten Tomatoes, Metacritic, OMDb, TMDB or JustWatch.

## Works on

| | Supported |
| --- | --- |
| **Computers** | macOS, Windows, Linux and ChromeOS, all the same way |
| **Browsers** | Chrome, Edge, Brave, Arc, Opera, Vivaldi and other Chromium browsers, version 116 or newer |
| **Not yet** | Safari (needs a separate Mac app wrapper), Firefox (needs a few changes) |
| **Not possible** | Phones and tablets: Chrome on iPhone, iPad and Android does not run extensions |

## Install

1. Download `couchwise-<version>.zip` from the [latest release](../../releases/latest) and unzip it. (Or clone this repository and use its `extension` folder.)
2. Open `chrome://extensions` in Chrome (or Edge, Brave, Arc or another Chromium browser).
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose the unzipped folder (the one with `manifest.json` in it).
5. The settings page opens and walks you through the rest.

Pin Couchwise from the puzzle-piece menu so its button is always in the toolbar.

To update, unzip the new release over the old folder and click the reload arrow on Couchwise's card in `chrome://extensions`.

## Set up (about five minutes, once)

The settings page has these steps with links, in order.

1. **Two free keys.** Each person uses their own key, so nobody's limits are shared.
   - **TMDB** (what is on Netflix, posters, search, picks): create a free account at [themoviedb.org](https://www.themoviedb.org/signup), then under **Settings, API** request a key for personal use. Either the "API Key" or the "API Read Access Token" works.
   - **OMDb** (IMDb, Rotten Tomatoes and Metacritic scores): request a free key at [omdbapi.com/apikey.aspx](https://www.omdbapi.com/apikey.aspx) and click the activation link in the email. The free key allows 1,000 lookups a day; scores are kept for two weeks and Couchwise stops just under the limit.

   Paste both, choose your Netflix country and press **Save and test**. Couchwise then loads the list of titles on Netflix in your country, which takes about a minute.

2. **Profiles (optional, for personal picks).** On Netflix, open **Account, Profiles**, choose a profile, then **Watch history** (called "Viewing activity" on some versions of Netflix), and click **Download All** at the bottom. Back in Couchwise settings, give the profile a name, choose the downloaded `NetflixViewingHistory.csv` and press **Import**. Repeat for each profile you want picks for.

3. **Browse.** Click the Couchwise button in the toolbar.

## How the picks work

1. Each title in a profile's history gets a weight from how much of it was watched and how recently. A series binged to the end counts far more than one sampled episode.
2. The favourites (up to 40) are looked up on TMDB and their "recommendations" lists are combined. A title recommended by several favourites rises to the top. Titles already watched, and titles not on Netflix in your country, are left out.
3. Each pick's match is shown as a percentage. Other titles get a lower score from how well their genres and language fit the profile.
4. The slider blends that match with the public rating. On "My taste", ratings are ignored. Towards "Ratings", poorly rated titles sink, though picks from your own favourites keep half their weight.

TMDB's terms allow keeping its data for at most six months, so Couchwise rebuilds picks after about three months (when you open the settings page) and removes them after about five, counting the age of the oldest TMDB data in them. Your imported history stays, and the settings page rebuilds the picks from it.

## Limits

- The Netflix catalogue comes from TMDB (with data from JustWatch). It is usually right but can lag a few days behind Netflix.
- Ratings exist only where IMDb, Rotten Tomatoes and TMDB have them. Some regional titles have few or none, which is what the "More ratings" links are for.
- Netflix's downloaded history has no thumbs ratings, so picks use what you watched and how much.

## Development

No build step and no dependencies. Plain JavaScript for Chrome's Manifest V3.

```
extension/
  manifest.json
  src/
    app.html/js/css     the Couchwise page: list, filters, search, details
    options.html/js/css settings: keys, country, profile import, data
    background.js       toolbar button and tidy-up of old data
    lib/
      core.js           pure logic: titles, CSV, taste, picks, moods, rating links (tested in Node)
      api.js            settings, cache, OMDb and TMDB clients
      lookups.js        scores, episode ratings and details, with caching
      builder.js        Netflix catalogue and profile building
tests/                  node:test suites, with fake chrome.storage and fetch
scripts/make_icons.py   draws the icons without any image library
```

```bash
npm test          # runs every test (Node 20 or newer)
npm run check     # syntax check of every script
npm run package   # zips the extension folder into couchwise.zip
```

Pushing a tag such as `v1.0.0` builds the zip and attaches it to a GitHub release (see `.github/workflows/release.yml`).

Pull requests are welcome. Please keep the rules the tests enforce: no `innerHTML` or `eval`, no new permissions without a reason, no keys in the code, and nothing that runs on netflix.com.

## Credits

<img src="extension/icons/tmdb.svg" alt="TMDB" height="14" /> This product uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.

- Streaming availability from [JustWatch](https://www.justwatch.com/), through TMDB.
- IMDb, Rotten Tomatoes and Metacritic scores through the [OMDb API](https://www.omdbapi.com/).

## License

[MIT](LICENSE). The TMDB logo belongs to TMDB and is used as their attribution rules ask.
