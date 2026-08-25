# Xiaoheiwo · Demon Spirit Community

A Luo Xiaohei-themed community website, live at `https://xiaoheiwo.cn`.

"Xiaoheiwo" is one integrated open-source project built around the world of Luo Xiaohei and spirit companions. It brings together a chat room, forum, fan works, Live2D desktop pet, interactive pages, and a music player into a small but complete Luo Xiaohei community. The main code lives in the [xiaoheiwo/](xiaoheiwo/) directory.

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

## How modules connect

- SSO runs through the whole site: `pass-server.js` provides one account system shared by the chat room and fan works
- The chat room is the core of the community; its plugin market accepts `*.mlpack` / `*.ctpark` plugins
- The desktop pet lives in `luo-lv2d/`; `luo-lv2d-toy/` holds web release copies of the same pet
- Character art and background music are shared across modules

## Repository layout

```
htdocs/
├── README.md / README.en.md    # This file (Chinese / English)
├── LICENSE                     # Project license (GNU AGPLv3)
├── index.html                  # SSO login page
├── pass-server.js              # SSO backend service
├── db.js                       # Storage layer (MySQL primary + JSON dual-write, auto-fallback to files)
├── schema.sql                  # MySQL schema script (16 data tables)
├── migrate-to-mysql.js         # JSON → MySQL data migration script
└── xiaoheiwo/                  # Xiaoheiwo main code (all modules above)
```

## Running

- Static parts: serve with any web server (Apache / Nginx)
- Chat room: requires Node.js (`cd xiaoheiwo/chat && npm install && npm start`), see [xiaoheiwo/chat/README.md](xiaoheiwo/chat/README.md)
- SSO: provided by `pass-server.js`
- Data storage: requires MySQL / MariaDB. Data is stored in MySQL as the primary store with JSON files kept in sync (dual-write, auto-fallback to pure files when DB is unreachable). The storage layer is [db.js](db.js); connection settings can be overridden with a `db.config.json` in the repo root or the env vars `DB_HOST / DB_PORT / DB_USER / DB_PASSWORD / DB_NAME` (defaults: `127.0.0.1:3306`, database `xiaoheiwo`). On first run execute [schema.sql](schema.sql) to create the database and tables; existing JSON data can be imported with [migrate-to-mysql.js](migrate-to-mysql.js)

## License

Xiaoheiwo Demon Spirit Community is one integrated open-source project. All code is licensed under the GNU Affero General Public License v3 (AGPLv3), see [LICENSE](LICENSE).
