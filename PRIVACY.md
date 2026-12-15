# Privacy

Couchwise has no server and collects nothing. There is no analytics, no tracking and no account.

## What is stored, and where

Everything lives in your browser's extension storage (`chrome.storage.local`) on your own computer:

- your OMDb and TMDB keys and your country
- the viewing-history files you choose to import, and the taste profiles built from them
- the streaming services you tick, cached scores and details, and the list of titles on those services in your country
- your sort, profile and slider choices
- My list: the titles you save with the heart, with their name, year, genres and poster so the list still shows them after they leave your services

Nothing is synced to other devices. "Delete all Couchwise data" on the settings page removes all of it, and so does removing the extension. Data from TMDB is kept for at most six months: My list refreshes a saved title's details before then, and keeps only the title's ID if it cannot.

## What leaves your browser

Couchwise talks to these services, always over HTTPS:

| Service | What it receives | Why |
| --- | --- | --- |
| [TMDB](https://www.themoviedb.org/) API, with your key | Your country; the services you tick; what you type in search; TMDB IDs of titles you open or scroll past; the names of titles in an imported history (to match them); the TMDB IDs of a profile's favourite titles | The streaming services in your country and what is on the ones you tick, search, details, posters, recommendations, episode ratings IMDb lacks |
| TMDB image server (`image.tmdb.org`) | Requests for poster images | Posters |
| [OMDb](https://www.omdbapi.com/), with your key | IMDb IDs of titles you open or scroll past | IMDb, Rotten Tomatoes and Metacritic scores, episode ratings |

Neither service receives your Netflix account, profile names or viewing dates. Like any website, they see your IP address when your browser contacts them, and their own privacy policies apply to those requests.

Couchwise never runs on, reads from or sends anything to Netflix or any other streaming service. The viewing history comes only from the file you download from Netflix yourself and choose to import. The "Watch on Netflix", "Where to watch", "More ratings" and IMDb links are ordinary links: nothing is sent to those sites unless you click one, and then your browser opens it like any other link.

## Permissions

- `storage`, `unlimitedStorage`: to keep the data above. A long history plus the cache can be larger than Chrome's default quota.
- Access to `www.omdbapi.com` and `api.themoviedb.org`: to look titles up.

Couchwise asks for no access to any website you visit.
