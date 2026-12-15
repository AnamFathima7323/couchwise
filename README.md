# Couchwise

*It's Saturday night. You're on the couch, snacks ready, scrolling through your streaming services. Something looks promising, but is it actually good? So you open another tab. IMDb rating. Rotten Tomatoes. A few reviews. Then the episode ratings, because you need to know if the show starts strong and ends strong, or falls apart in season 3. Is it even worth committing to?*

*Twenty minutes later, you give up and put on the same show you've already finished three times.*

I know that pain. That's exactly why I built Couchwise: a free Chrome extension that puts everything streaming on your services in one place, with the answers already there.

**Ratings and picks for what is streaming in your country.** Couchwise opens its own page, listing every title on the streaming services you have (Netflix, Prime Video, Disney+, Shahid, JioHotstar or any other TMDB lists where you live), with the information you would otherwise look up one title at a time:

- **IMDb and Rotten Tomatoes** scores on every title, plus Metacritic in the details.
- **Filters**: mood, genre, language, year, show or film, and minimum rating, with **Clear filters** to reset them in one click. Year can be this year, the last 5 years, a decade (the 1990s, the 2010s) or any range you pick, including a single year. Sort by IMDb rating, Rotten Tomatoes, popularity or newest. The IMDb and Rotten Tomatoes sorts list only titles that have that score: the page looks up the most popular titles for you, and **Check more titles** looks up the next 40 (a free OMDb key allows 1,000 lookups a day, and each is remembered for two weeks).
- **A list that stays still**: cards keep their place while scores load. When new scores have arrived, a **Re-sort** link puts the list in order with them.
- **Personal picks for each profile**: import a Netflix profile's viewing history, and Couchwise ranks titles by how well they fit that profile, saying why ("because you watched X and Y"). A slider moves the ranking between your own taste and public ratings.
- **Episode ratings**: every episode of every season in one grid, with season averages and the best episode.
- **Your services only**: tick the services you have, and only those are downloaded. Rent-or-buy stores, free channels, "with Ads" copies of a plan and services with very few titles in your country wait under "Show all", so the real ones are easy to find. With more than one, each card says where it streams, and a Service filter narrows the list.
- **My list**: tap the heart on any title to save it for later. The My list button shows only your saved titles, with every filter still working, and can sort them by when you saved them. Titles stay on the list even if they leave your services.
- **Surprise me** for when you cannot decide: one well-rated title you have not seen, picked for your taste from the list as you have filtered it, with a short note on why to watch it. "Another one" picks again.
- **Search** any film or show, on your services or not.
- **More ratings** for Korean, other Asian and Indian titles: links to MyDramaList, Naver, Watcha Pedia, MocTale and Letterboxd, opened only when you click them.

![Comfort watch shows with match scores, and the details panel for Seinfeld with its episode ratings](docs/screenshots/picks-and-details.jpg)

<p>
  <img src="docs/screenshots/personal-picks.jpg" width="49%" alt="Personal picks for a profile, each saying which watched titles it comes from" />
  <img src="docs/screenshots/title-details.jpg" width="24%" alt="Details for one show: scores, awards, TMDB tags and every episode's rating" />
  <img src="docs/screenshots/import-profile.jpg" width="24%" alt="Importing a Netflix profile's watch history in Settings" />
</p>

Everything runs in your browser. There is no server and no account, and your history, profiles and keys stay on your computer. Couchwise never runs on netflix.com or any streaming site; "Watch on Netflix" just opens Netflix's own search, and "Where to watch" opens TMDB's page of links for the title. See [PRIVACY.md](PRIVACY.md).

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

To update, unzip the new release over the old folder and click the reload arrow on Couchwise's card in `chrome://extensions`. After an update, reload any Couchwise or settings tab that was already open.

Listings on the Chrome Web Store and Edge Add-ons are on the way. Once they are live, installing is one click there and updates arrive by themselves.

## Set up (about five minutes, once)

The settings page has these steps with links, in order.

1. **Two free keys.** Each person uses their own key, so nobody's limits are shared. Both are free and need no card. Step-by-step instructions are in [Getting your free keys](#getting-your-free-keys) below.
   - **TMDB**: what is streaming, posters, search and picks.
   - **OMDb**: IMDb, Rotten Tomatoes and Metacritic scores.

   Paste both, choose your country and press **Save and test**. The list of streaming services in your country then appears: tick the ones you have and press **Save and test** again. Couchwise loads the titles on those services, about a minute per service. Ticking or unticking one later only downloads or drops that service.

2. **Profiles (optional, for personal picks).** On Netflix, open **Account, Profiles**, choose a profile, then **Watch history** (called "Viewing activity" on some versions of Netflix), and click **Download All** at the bottom. Back in Couchwise settings, give the profile a name, choose the downloaded `NetflixViewingHistory.csv` and press **Import**. Repeat for each profile you want picks for. Importing takes one to three minutes per profile (longer for a big history). It is not stuck: a progress line at the top of the settings page shows where it is, so keep that tab open until it says "Done".

3. **Browse.** Click the Couchwise button in the toolbar. Cannot decide? Press **Surprise me**.

## Getting your free keys

### TMDB key (about 3 minutes)

1. Go to [themoviedb.org/signup](https://www.themoviedb.org/signup), create a free account, and click the link in the confirmation email TMDB sends you.
2. Log in and open [Settings, API](https://www.themoviedb.org/settings/api) (your avatar at the top right, then **Settings**, then **API** in the left menu).
3. Click **+ Create**.
4. When asked "Is the intended use of our API for personal use?", choose **Yes, this is for my own personal use only**.
5. Read and accept TMDB's terms of use.
6. Fill in the short form. Anything sensible works, for example:
   - **Application Name**: `Couchwise`
   - **Application URL**: `https://github.com/AnamFathima7323/couchwise`
   - **Application Summary**: `Personal Chrome extension to see ratings and pick what to watch.`
   - Your name and contact details, which TMDB asks for every developer account.
7. Submit. You are back on the API page, which now shows an **API Key** (32 characters) and a much longer **API Read Access Token**. Copy either one; Couchwise accepts both.

### OMDb key (about 2 minutes, plus the email)

1. Go to [omdbapi.com/apikey.aspx](https://www.omdbapi.com/apikey.aspx).
2. Under **Account Type**, choose **FREE! (1,000 daily limit)**.
3. Enter your email, first name, last name and a short note on how you will use it (for example `Personal Chrome extension`), then submit.
4. OMDb emails you the key (8 characters) and an **activation link**. Click the link: the key does not work until you do.
5. The email can take a while, especially for Hotmail, Outlook, Live and Yahoo addresses. Check your spam folder. If nothing arrives within an hour, OMDb's page says to contact them directly.

### Putting them in

Open Couchwise's settings (it opens on install, or right-click the toolbar button and choose **Options**), paste both keys, choose your country, tick your services and press **Save and test**. It says "Both keys work." when they are right. If it says the OMDb key is not valid, the activation link has probably not been clicked yet.

Keep your keys to yourself: anyone with them could use up your daily limits. They are stored only in your browser.

## How the picks work

1. Each title in a profile's history gets a weight from how much of it was watched and how recently. A series binged to the end counts far more than one sampled episode.
2. The favourites (up to 40) are looked up on TMDB and their "recommendations" lists are combined. A title recommended by several favourites rises to the top. Titles already watched, and titles not on your services in your country, are left out.
3. Each pick's match is shown as a percentage. Other titles get a lower score from how well their genres and language fit the profile.
4. The slider blends that match with the public rating. On "My taste", ratings are ignored. Towards "Ratings", poorly rated titles sink, though picks from your own favourites keep half their weight.

**Moods** come from TMDB's keywords, the tags its contributors add to each title ("plot twist", "time loop", "tearjerker", "based on true story", "sitcom"...), plus a few genre searches with genres that rule a mood out. So a film is "Mind-bending" because it is tagged with a twist or a time loop, not just because it is Fantasy. The same moods feed the picks: if what you watch is mostly emotional or mostly mind-bending, titles with that mood score higher for you. A title can have several moods, and some have none when TMDB has no tags for it.

TMDB's terms allow keeping its data for at most six months, so Couchwise rebuilds picks after about three months (when you open the settings page) and removes them after about five, counting the age of the oldest TMDB data in them. Your imported history stays, and the settings page rebuilds the picks from it.

## Limits

- What streams where comes from TMDB (with data from JustWatch). It is usually right but can lag a few days behind the services.
- Only subscription titles are listed, not ones you rent or buy.
- Personal picks need a Netflix viewing history, because Netflix is the only service that lets you download one. The picks themselves can come from any of your services.
- Ratings exist only where IMDb, Rotten Tomatoes and TMDB have them. Some regional titles have few or none, which is what the "More ratings" links are for.
- Netflix's downloaded history has no thumbs ratings, so picks use what you watched and how much.

## Development

No build step and no runtime dependencies. Plain JavaScript for Chrome's Manifest V3. The only development dependency is jsdom, for the page tests.

```
extension/
  manifest.json
  src/
    app.html/js/css     the Couchwise page: list, filters, search, details
    options.html/js/css settings: keys, country, streaming services, profile import, data
    background.js       toolbar button and tidy-up of old data
    lib/
      core.js           pure logic: titles, CSV, taste, picks, moods, rating links (tested in Node)
      api.js            settings, cache, OMDb and TMDB clients
      lookups.js        scores, episode ratings and details, with caching
      builder.js        catalogue (per service) and profile building
tests/                  node:test suites, with fake chrome.storage and fetch
  page/                 the real pages in jsdom against a fake TMDB and OMDb: every feature,
                        and the filters checked against an independent oracle
scripts/make_icons.py   draws the icons without any image library
scripts/make_store_images.swift   draws the store screenshots and promo tiles (macOS)
store/                  Chrome Web Store and Edge Add-ons listing text and images
```

```bash
npm ci            # installs jsdom for the page tests
npm test          # runs every test (Node 20 or newer)
npm run sweep     # every filter in every combination, with and without profiles (slow)
npm run check     # syntax check of every script
npm run package   # zips the extension folder into couchwise.zip
```

Pushing a tag such as `v1.1.0` builds the zip and attaches it to a GitHub release (see `.github/workflows/release.yml`).

Pull requests are welcome. Please keep the rules the tests enforce: no `innerHTML` or `eval`, no new permissions without a reason, no keys in the code, and nothing that runs on netflix.com.

## Credits

<img src="extension/icons/tmdb.svg" alt="TMDB" height="14" /> This product uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.

- Streaming availability from [JustWatch](https://www.justwatch.com/), through TMDB.
- IMDb, Rotten Tomatoes and Metacritic scores through the [OMDb API](https://www.omdbapi.com/).

## License

[MIT](LICENSE). The TMDB logo belongs to TMDB and is used as their attribution rules ask.
