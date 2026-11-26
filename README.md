# Emerald 21 Blackjack

A casino-style, six-deck Blackjack game in a single HTML file, with an exact odds engine and a built-in coach.

- **Exact live odds.** For every available move (Hit, Stand, Double, Split) the HUD shows win/push/loss chances and expected value, computed combinatorially from the exact unseen cards in the shoe. The best play is highlighted.
- **Authentic rules.** 6 decks, dealer stands on soft 17, dealer peeks, Blackjack pays 3:2, double on any two cards and after split, re-split to 4 hands, split aces get one card, insurance pays 2:1, reshuffle at a ~75% cut card.
- **Coach & Stats.** Every decision is logged with the EV it cost. You get instant feedback on suboptimal plays, an accuracy breakdown by hand type, your costliest mistakes explained in plain English, bet-sizing telemetry against the true count, and personalised tips.

## Play

Open the GitHub Pages site for this repo, or open `index.html` directly in any modern browser.

Keyboard: `H` hit · `S` stand · `D` double · `P` split · `Space` deal · `1–4` chips · `Y`/`N` insurance · `C` coach · `O` odds HUD · `F` feedback · `M` mute.

## How updates go live

Every push to `main` runs `.github/workflows/deploy.yml`, which stamps a build id and publishes to GitHub Pages (usually live within a minute). Open copies of the game check `version.json` every 30 seconds and reload themselves between rounds when a new build appears. The bankroll and coach log are kept in the browser, so they survive the reload.

## Editing

`index.html` is the playable game. The readable sources are in `src/`:

- `src/engine.js`: the probability engine (runs in a Web Worker)
- `src/main.js`: game, animation, sound and coaching logic
- `src/template.html`: markup and styles

After editing anything in `src/`, run `python3 src/build.py` to regenerate `index.html`, then commit and push.
