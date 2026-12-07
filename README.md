<p align="center"><img src="public/icon.png" width="128" alt="Burrow & Borrow icon"></p>

# Burrow & Borrow

A Go vs Rust arena shooter. Gophers and crabs share one arena, and each faction runs on its own server: Gopherz on [Laravel for Go](https://laravel.com/go) and Crustaceanz on [Laravel for Rust](https://laravel.com/rust).

Play it at **https://burrow-and-borrow.laravel.cloud**.

Pick a name and a side, walk the arena, and shoot the other faction. A hit is worth 1 point and a kill 10. Speed and rapid-fire power-ups spawn around the map. Each faction has a special with a 15 s cooldown:

- **Goroutine Burst** (Gopherz) fires 12 bullets in a circle.
- **Borrow Checker** (Crustaceanz) shields the crab for 2 s.

On a desktop, WASD or the arrow keys walk, the mouse aims, the left mouse button fires, and Space uses the special. On a phone, the left stick walks, the right stick aims and fires, and a button uses the special. Bots keep each side at 20 or more. A human who joins replaces one of their side's bots, and when one side has more than 20 humans, the other side gets bots to match.

This repo is the browser client and the shared protocol. The servers live in [burrow-and-borrow-gopherz](https://github.com/WendellAdriel/burrow-and-borrow-gopherz) and [burrow-and-borrow-crustaceanz](https://github.com/WendellAdriel/burrow-and-borrow-crustaceanz).

## How it works

- **Two servers, one arena.** A player connects only to the server of the faction they picked. Each server runs the game loop 20 times a second, moves its own faction's players and bullets, and draws the other faction from what its peer sends.
- **A link between the servers.** The Gopherz server dials the Crustaceanz server's `/link` socket with a shared bearer token (`ARENA_LINK_SECRET`). Each side sends a binary `tick` 20 times a second with every player of its faction and the events since the last tick.
- **Split authority.** Only the victim's server decides a hit, so a server never damages players it does not own. The shooter's server then scores it. Power-ups are split by ID: Gopherz owns the even ones and Crustaceanz the odd ones, and the owner settles who picked one up first.
- **When the link drops**, each server keeps its own faction playing against its bots, and the next connection resynchronizes both sides.
- **One protocol, three implementations.** [`protocol/PROTOCOL.md`](protocol/PROTOCOL.md) specifies every message between the client and the servers and between the two servers. `protocol/vectors/*.json` holds golden vectors made by [an encoder](scripts/generate-protocol-vectors.mjs) that shares no code with any codec. The TypeScript, Go, and Rust codecs and name filters are all tested against them. Each server keeps a copy of `protocol/`, updated with `make protocol-sync`.
- **A thin browser.** The React page decodes binary frames, interpolates between the last two, and draws them on a canvas. It predicts your own player, moving them at once with the servers' movement rules and correcting from each frame, timed by a ping once a second. The canvas shows a forest clearing where gophers and crabs, each in one of five coats, carry blasters. The landing page shows each faction's players, bots, score, and server RAM. In game, a panel shows both servers' meters side by side: RAM, CPU, step time, bytes sent per second, and the link's round trip.
- **Hall of fame and score cards.** The lobby shows the 10 best session scores of named players from both factions, served by the Gopherz server. After a death, a player can share a 1200×630 score card by downloading it or copying the image.

## Fair play

- **Message budget.** Each player socket may send a burst of 200 messages, refilled at 60 a second, so input that queued behind a stalled connection gets through and a flood is closed.
- **A few games per address.** Each IP address may hold 20 games on each server (`ARENA_MAX_PER_IP`). A refused browser is told why when its socket closes.
- **No offensive names.** A name is required, and both the lobby and the servers refuse names that read as slurs or profanity. The filter sees through lookalikes and spaced-out letters, as in "sh1t" or "f u c k", and checks word by word, so "Push It" and "Scunthorpe" are fine. All three repos must agree on [`protocol/vectors/names.json`](protocol/vectors/names.json).

## Benchmarks

Measured on Laravel Cloud on 2026-12-06. Each server runs as one `flex-512mb` replica, the smallest app instance size Cloud offers. Both are in `us-east-2`, and the link's round trip is about 25 ms.

| Load per server               | Runtime    | Tasks          | RAM (RSS)   | CPU             | Step   | Sent           |
| ----------------------------- | ---------- | -------------- | ----------- | --------------- | ------ | -------------- |
| 20 bots, no players           | Go 1.27    | 35 goroutines  | about 23 MB | 1% of one CPU   | 105 µs | none           |
| 20 bots, no players           | Rust 1.100 | 24 Tokio tasks | about 29 MB | 0.5% of one CPU | 40 µs  | none           |
| 40 players firing and turning | Go 1.27    | 94 goroutines  | about 29 MB | 13% of one CPU  | 260 µs | about 2.4 MB/s |
| 40 players firing and turning | Rust 1.100 | 44 Tokio tasks | about 34 MB | 8% of one CPU   | 100 µs | about 2.4 MB/s |

In the 40-player run, 40 load-test sockets on each server sent input 30 times a second for 65 s, from two addresses. All 80 stayed open to the end, and each got about 19.5 frames a second, averaging about 3 KB each. Step is the mean time of one 20 Hz world step, sampled every 5 s.

## Running locally

You need Node.js 24+. Start both servers first, as their READMEs describe, then point the client at them:

```shell
npm install
PUBLIC_GOPHERZ_URL=http://localhost:8101 PUBLIC_CRUSTACEANZ_URL=http://localhost:8102 npm run dev
```

Then open http://localhost:4321. Without those variables, the client uses the servers on Laravel Cloud.

## Checks

```shell
make check     # vitest, astro check, prettier, and the build
make vectors   # regenerate protocol/vectors after a protocol change
```

After a protocol change, run `make protocol-sync` in both server repos.

## Deployment

The client is a static site on [Laravel Cloud](https://cloud.laravel.com). Cloud builds it with `npm run build -- --site "$APP_URL"` and serves `dist/`.

## License

Burrow & Borrow is open-source software licensed under the [MIT license](LICENSE.md).
