<p align="center"><img src="public/icon.png" width="128" alt="Burrow & Borrow icon"></p>

# Burrow & Borrow

Total War between Go and Rust. Gophers and crabs fight on one big battlefield, and each faction runs on its own server: Gopherz on [Laravel for Go](https://laravel.com/go) and Crustaceanz on [Laravel for Rust](https://laravel.com/rust). Nobody plays. Everyone watches, and anyone can send in more troops.

Watch it at **https://burrow-and-borrow.laravel.cloud**.

- **A battle every hour.** Each battle runs from one UTC hour to the next. The side with more kills wins, and equal kills are a draw.
- **Troops are bots.** Each side always has at least 20 troops alive. A troop that dies is gone for the battle, and a side that drops under 20 gets new base troops at once.
- **Viewers send reinforcements.** The **+ Gopher** and **+ Crustacean** buttons add one troop to that side, once a second per IP address, up to 200 alive a side. Each troop gets a tag such as "Brave Pincer", and **Show me** follows the one you added.
- **Specials** have a 15 s cooldown. **Goroutine Burst** (Gopherz) fires 12 bullets in a 60° fan. **Borrow Checker** (Crustaceanz) shields the crab for 1 s.
- **Heroes.** The troop with the most kills is the Ace, drawn in gold with a star. The troop alive the longest is the Veteran, drawn in silver with a medal.

Drag the map, or use the arrow keys, to look around. Tap the minimap to jump. The stats panel shows the battle so far and both servers' meters side by side, and **History** lists every finished battle with its charts and stats.

This repo is the browser client and the shared protocol. The servers live in [burrow-and-borrow-gopherz](https://github.com/WendellAdriel/burrow-and-borrow-gopherz) and [burrow-and-borrow-crustaceanz](https://github.com/WendellAdriel/burrow-and-borrow-crustaceanz).

## How it works

- **Two servers, one battlefield.** Each server runs its own faction's troops 20 times a second and draws the other faction from what its peer sends. Either server can show the whole battle, so the watch page picks one at random and lets the viewer switch.
- **A link between the servers.** The Gopherz server dials the Crustaceanz server's `/link` socket with a shared bearer token (`ARENA_LINK_SECRET`). Each side sends a binary `tick` 20 times a second with every troop of its faction and the events since the last tick, and a `stats` message once a second with its totals.
- **Split authority.** Only the victim's server decides a hit, so a server never damages troops it doesn't own. The shooter's server then counts it.
- **Only the view.** The watch page tells its server which part of the 8000 × 5000 map is on screen. The server sends 10 frames a second with the troops and bullets in that part, and a minimap with every troop once a second.
- **History on Gopherz.** Gopherz saves the running battle every minute and the finished battle at the hour, with Crustaceanz's final totals from the link, in Postgres. The history pages read it from `GET /battles`.
- **One protocol, three implementations.** [`protocol/PROTOCOL.md`](protocol/PROTOCOL.md) specifies every message between the client and the servers and between the two servers. `protocol/vectors/*.json` holds golden vectors made by [an encoder](scripts/generate-protocol-vectors.mjs) that shares no code with any codec. The TypeScript, Go and Rust codecs are all tested against them. Each server keeps a copy of `protocol/`, updated with `make protocol-sync`.

## Benchmarks

Measured on 2026-12-07 in a 2-CPU Linux sandbox, both servers on one machine as release builds, so the link's round trip is under 1 ms. Each side held 200 troops, the `WAR_MAX_TROOPS` cap, and each server had 40 viewer sockets looking at a random 1600 × 900 part of the map that moved every 2 s, for 55 s.

| Server      | Runtime    | Tasks                 | RAM (RSS)   | CPU                | Step, mean of samples | Step, worst sample | Sent            |
| ----------- | ---------- | --------------------- | ----------- | ------------------ | --------------------- | ------------------ | --------------- |
| Gopherz     | Go 1.27    | about 297 goroutines  | 35 to 37 MB | 6 to 9% of one CPU | about 400 µs          | 508 µs             | 290 to 460 KB/s |
| Crustaceanz | Rust 1.100 | about 244 Tokio tasks | 40 to 42 MB | 5 to 7% of one CPU | about 290 µs          | 637 µs             | 340 to 600 KB/s |

All 80 viewers stayed open and each got about 9.8 frames a second at about 8 KB/s. A step must finish within 50 ms, so 200 a side leaves plenty of room. Laravel Cloud numbers on `flex-512mb` will follow the first deploy.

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
make map       # regenerate protocol/map.json from its seeded script
```

After a protocol change, run `make protocol-sync` in both server repos.

## Deployment

The client is a static site on [Laravel Cloud](https://cloud.laravel.com). Cloud builds it with `npm run build -- --site "$APP_URL"` and serves `dist/`.

## License

Burrow & Borrow is open-source software licensed under the [MIT license](LICENSE.md).
