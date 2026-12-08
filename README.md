<p align="center"><img src="public/icon.png" width="128" alt="Burrow & Borrow icon"></p>

# Burrow & Borrow

Total War between Go and Rust. Gophers and crabs fight on one big battlefield, and each faction runs on its own server: Gopherz on [Laravel for Go](https://laravel.com/go) and Crustaceanz on [Laravel for Rust](https://laravel.com/rust). Nobody plays. Everyone watches, and anyone can send in more troops.

Watch it at **https://burrow-and-borrow.laravel.cloud**.

- **A battle every hour.** Each battle runs from one UTC hour to the next. The side with more kills wins, and equal kills are a draw.
- **Troops are bots.** Each side always has at least 20 troops alive. A troop that dies is gone for the battle, and a side that drops under 20 gets new base troops at once.
- **Viewers send reinforcements.** Pick a class above the **+ Gopher** or **+ Crab** button and add one troop of it to that side, up to 200 alive a side. Each IP address waits per class: 1 s for a grunt, 2 s for a scout, 3 s for a sniper or medic and 5 s for a heavy, and a side holds at most 20 heavies. Each troop gets a tag such as "Brave Pincer", and **Show me** follows the one you added.
- **Five classes.** Grunts (Gopher and Crab) are the all-rounders. Heavies (Big Gopher and Lobster) are twice the size with 250 HP. Scouts (Mini Gopher and Shrimp) are fast and see far with 50 HP. Snipers (Gopher Ranger and Mantis Shrimp) hit for 60 from 1600 units away. Medics (Gopher Doc and Hermit Crab) heal allies around them by 5 HP a second. Base troops come in a fixed mix that is the same on both sides.
- **Five arenas.** Battles rotate through Forest, Desert, Snow, Swamp and Ruins, one an hour. Snow has ice where troops slide, the swamp has water that halves their speed and fog that halves what bots see, the desert's sandstorms do the same for 2 minutes of every 5, and the ruins are packed with walls. Every map is mirrored, so neither side gets better ground.
- **Power-ups.** Spots on the map hold speed, rapid fire, a medkit (+50 HP), double damage or a rally banner (Speed for every ally within 400 units). Every 10 minutes an airdrop crate lands on the center line with ricochet bullets, an overshield that soaks up 40 damage, or double damage.
- **Specials** have a 15 s cooldown. **Goroutine Burst** (Gopherz) fires 7 Grunt-strength bullets in a 60° fan, whatever the class. **Borrow Checker** (Crustaceanz) shields the crab for 1.25 s.
- **Heroes.** The troop with the most kills is the Ace, drawn in gold with a star. The troop alive the longest is the Veteran, drawn in silver with a medal.

Drag the map, or use the arrow keys, to look around. Tap the minimap to jump. The stats panel shows the battle so far and both servers' meters side by side, and **History** lists every finished battle with its arena, charts and stats, and the Go vs Rust record on each arena.

This repo is the browser client and the shared protocol. The servers live in [burrow-and-borrow-gopherz](https://github.com/WendellAdriel/burrow-and-borrow-gopherz) and [burrow-and-borrow-crustaceanz](https://github.com/WendellAdriel/burrow-and-borrow-crustaceanz).

## How it works

- **Two servers, one battlefield.** Each server runs its own faction's troops 20 times a second and draws the other faction from what its peer sends. Either server can show the whole battle, so the watch page picks one at random and lets the viewer switch.
- **A link between the servers.** The Gopherz server dials the Crustaceanz server's `/link` socket with a shared bearer token (`ARENA_LINK_SECRET`). Each side sends a binary `tick` 20 times a second with every troop of its faction and the events since the last tick, and a `stats` message once a second with its totals.
- **Split authority.** Only the victim's server decides a hit, so a server never damages troops it doesn't own. The shooter's server then counts it.
- **Only the view.** The watch page tells its server which part of the 8000 × 5000 map is on screen. The server sends 10 frames a second with the troops and bullets in that part, and a minimap with every troop once a second.
- **History on Gopherz.** Gopherz saves the running battle every minute and the finished battle at the hour, with Crustaceanz's final totals from the link, in Postgres. The history pages read it from `GET /battles`.
- **One protocol, three implementations.** [`protocol/PROTOCOL.md`](protocol/PROTOCOL.md) specifies every message between the client and the servers and between the two servers. `protocol/vectors/*.json` holds golden vectors made by [an encoder](scripts/generate-protocol-vectors.mjs) that shares no code with any codec. The TypeScript, Go and Rust codecs are all tested against them. Each server keeps a copy of `protocol/`, updated with `make protocol-sync`.

## Benchmarks

Measured on 2026-12-08 in a 2-CPU Linux sandbox, both servers on one machine as release builds, so the link's round trip is under 1 ms. Each side held 200 troops, the `WAR_MAX_TROOPS` cap, in the base class mix (120 Grunts and 20 each of Heavies, Scouts, Snipers and Medics, so Medics were healing), and each server had 40 viewer sockets looking at a random 1600 × 900 part of the map that moved every 2 s, for 55 s.

| Server      | Runtime    | Tasks                 | RAM (RSS)   | CPU                | Step, mean of samples | Step, worst sample | Sent            |
| ----------- | ---------- | --------------------- | ----------- | ------------------ | --------------------- | ------------------ | --------------- |
| Gopherz     | Go 1.27    | about 297 goroutines  | 36 to 38 MB | 5 to 8% of one CPU | about 360 µs          | 409 µs             | 390 to 510 KB/s |
| Crustaceanz | Rust 1.100 | about 245 Tokio tasks | 43 to 46 MB | 5 to 6% of one CPU | about 320 µs          | 647 µs             | 420 to 550 KB/s |

All 80 viewers stayed open and each got about 9.8 frames a second at about 9 KB/s. A step must finish within 50 ms, so 200 a side leaves plenty of room. With classes, the Go server stepped a little faster than in the Grunt-only war and the Rust server about 10% slower.

### On Laravel Cloud

Measured on 2026-12-08 on the live apps, each one `flex-512mb` replica, the smallest app instance size Cloud offers, both in `us-east-2`. One address added troops of every class as fast as the per-class waits allow, and troops died about as fast as they arrived, so each side held 30 to 90 troops. 40 viewer sockets per server, 20 from each of two addresses, watched for 55 s.

| Server      | Tasks                 | RAM (RSS)   | CPU                  | Step, mean of samples | Step, worst sample | Sent            |
| ----------- | --------------------- | ----------- | -------------------- | --------------------- | ------------------ | --------------- |
| Gopherz     | 171 to 188 goroutines | about 32 MB | 3 to 4% of one CPU   | about 185 µs          | 217 µs             | 217 to 263 KB/s |
| Crustaceanz | 74 to 87 Tokio tasks  | about 31 MB | 2 to 2.5% of one CPU | about 90 µs           | 119 µs             | 188 to 256 KB/s |

All 80 viewers stayed open and each got about 9.7 frames a second at about 3 KB/s.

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
make map       # regenerate protocol/maps from their seeded script
```

After a protocol change, run `make protocol-sync` in both server repos.

## Deployment

The client is a static site on [Laravel Cloud](https://cloud.laravel.com). Cloud builds it with `npm run build -- --site "$APP_URL"` and serves `dist/`.

## License

Burrow & Borrow is open-source software licensed under the [MIT license](LICENSE.md).
