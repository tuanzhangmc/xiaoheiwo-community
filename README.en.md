# Xiaoheiwo · Demon Spirit Community

A Luo Xiaohei-themed community website, live at `https://xiaoheiwo.cn`.

"Xiaoheiwo" is one integrated project built around the world of Luo Xiaohei and spirit companions. It brings together a chat room, forum, fan works, Live2D desktop pet, interactive pages, and a music player into a small but complete Luo Xiaohei community. The main code lives in the [xiaoheiwo/](xiaoheiwo/) directory.

## Modules

| Module | Description |
| ---- | ---- |
| [xiaoheiwo/chat/](xiaoheiwo/chat/README.md) | Chat room: realtime chat, forum, timeline, plugin market, admin panel, SSO. Node.js backend, full docs included |
| [xiaoheiwo/fan/](xiaoheiwo/fan/) | Fan works: publish / collect / comment / review paintings and novels |
| [xiaoheiwo/film/](xiaoheiwo/film/) | Video playback page |
| [xiaoheiwo/luo-lv2d/](xiaoheiwo/luo-lv2d/) | Live2D desktop pet: web version + Windows desktop version, with Luo Xiaohei and Xiaohei models |
| [xiaoheiwo/luo-lv2d-toy/](xiaoheiwo/luo-lv2d-toy/) | Web releases of the Live2D desktop pet |
| [xiaoheiwo/music-player/](xiaoheiwo/music-player/) | Music player with lyrics and vinyl visual |
| [xiaoheiwo/luoxiaohe-game-song-happy/](xiaoheiwo/luoxiaohe-game-song-happy/) | "Let's be friends~" interactive page: typewriter intro, achievements, weather switch, fishing game, poster generation |
| [xiaoheiwo/pages/](xiaoheiwo/pages/) | Site pages: about, characters, series, story |
| [xiaoheiwo/chatroom/](xiaoheiwo/chatroom/) | Chat room entry |
| [gitmkc/](gitmkc/) | Gitmkc creation platform: works plaza, submissions, profile, admin |
| [mekoncube/](mekoncube/) | MekonCube personal developer site |

## How modules connect

- SSO runs through the whole site: `server/pass-server.js` provides one account system shared by the chat room and fan works
- The chat room is the core of the community; its plugin market accepts `*.mlpack` / `*.ctpark` plugins
- The desktop pet lives in `luo-lv2d/`; `luo-lv2d-toy/` holds web release copies of the same pet
- Character art and background music are shared across modules

## Repository layout

```
htdocs/
├── README.md / README.en.md    # This file (Chinese / English)
├── index.html                  # SSO login page (root-home.js / styles-root.css)
├── server/                     # Node backend (SSO service, storage layer, migration script)
├── xiaoheiwo/                  # Xiaoheiwo main code (all modules above)
├── gitmkc/                     # Gitmkc creation platform
├── mekoncube/                  # MekonCube personal developer site
├── games/                      # Browser mini games (chrome-dinosaur, MC.html)
├── video/                      # Video playback page and asset notes
├── assets/                     # Shared assets (Font Awesome, media)
├── image/                      # Site images
├── RCDATA/                     # Easter-egg assets (sounds, GIFs)
├── deploy-tools/               # Deployment helpers (chunked file transfer)
└── sw.js / .htaccess           # Service Worker and Apache config
```

## Running

- Static parts: serve with any web server (Apache / Nginx)
- Chat room: requires Node.js (`cd xiaoheiwo/chat && npm install && npm start`), see [xiaoheiwo/chat/README.md](xiaoheiwo/chat/README.md)
- SSO: provided by `server/pass-server.js`
- Data storage: requires MySQL / MariaDB. Data is stored in MySQL as the primary store with JSON files kept in sync (dual-write, auto-fallback to pure files when DB is unreachable). The storage layer is [server/db.js](server/db.js); connection settings can be overridden with a `server/db.config.json` or the env vars `DB_HOST / DB_PORT / DB_USER / DB_PASSWORD / DB_NAME` (defaults: `127.0.0.1:3306`, database `xiaoheiwo`). On first run execute [server/schema.sql](server/schema.sql) to create the database and tables; existing JSON data can be imported with [server/migrate-to-mysql.js](server/migrate-to-mysql.js)

## Copyright

All code and assets in this repository are copyright of the author. Copying, redistribution, modified publication, or commercial use is prohibited without written permission.

## Disclaimer

This is a non-commercial fan community project providing information exchange and account services only; it is not affiliated with or endorsed by the official rights holders. All content related to "The Legend of Hei" (罗小黑战记), including characters, designs and works, remains the intellectual property of the original creators and MTJJ / Hanmu Chunhua Animation Studio. The site is not officially licensed; such content is provided for personal study and appreciation only, and may not be used commercially or redistributed. If any content infringes your rights, please contact the administrator for removal.
