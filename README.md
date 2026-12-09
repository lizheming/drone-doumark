![](assets/douban.png)
## drone-doumark

[![Build Status](https://github.com/lizheming/drone-doumark/actions/workflows/release.yml/badge.svg)](https://github.com/lizheming/drone-doumark/actions/workflows/release.yml)
<!-- [![Build Status](https://cloud.drone.io/api/badges/lizheming/drone-doumark/status.svg)](https://cloud.drone.io/lizheming/drone-doumark) -->

Drone plugin for Douban movie/book/music/game marked data sync automatically.
## Configuration

- `PLUGIN_ID`: Douban ID
- `DOUBAN_ID`: Same as `PLUGIN_ID`
- `PLUGIN_TYPE`: Douban data Type, enum value: movie, book, music, game default `movie`
- `DOUBAN_TYPE`: Same as `PLUGIN_TYPE`
- `PLUGIN_STATUS`: Douban data status, enum value: mark, doing, done, default `done`
- `DOUBAN_STATUS`: Same as `PLUGIN_STATUS`
- `PLUGIN_FORMAT`: Douban data store format, enum value：csv, json, notion, neodb default `csv`
- `DOUBAN_FORMAT`: Same as `PLUGIN_FORMAT`
- `PLUGIN_DIR`: Target where douban data sync to. It's a file path for `csv` and `json` format, and a notion database id for `notion` format. 
- `DOUBAN_DIR`: Same as `PLUGIN_DIR`
- `PLUGIN_NOTION_TOKEN`: Notion Integration Token
- `DOUBAN_NOTION_TOKEN`: Same as `PLUGIN_NOTION_TOKEN`
- `NOTION_TOKEN`: Same as `PLUGIN_NOTION_TOKEN`
- `PLUGIN_NEODB_TOKEN`: NeoDB Access Token
- `DOUBAN_NEODB_TOKEN`: Same as `PLUGIN_NEODB_TOKEN`
- `NEODB_TOKEN`: Same as `PLUGIN_NEODB_TOKEN`
## How to use

### Sync to CSV file

Copy as `.drone.yml` file into your repo. Then set a `@houly` schedule cronjob at drone web page.

```yml
# .drone.yml
kind: pipeline
type: docker
name: default

clone:
  disable: true

steps:
- name: douban
  image: lizheming/drone-doumark
  settings:
    id: lizheming
    type: movie
    format: csv
    dir: ./data/douban
```

RUN with docker directly:
```
docker run --rm \
  -e PLUGIN_ID=lizheming
  -e PLUGIN_TYPE=movie
  -e PLUGIN_FORMAT=csv
  -e PLUGIN_DIR=./data/douban
  lizheming/drone-doumark
```

### Sync to Notion

1. Create a Notion Integration at [My Integrations - Notion](https://www.notion.so/my-integrations). And here you can get `NOTION_TOKEN`.
    - Associated workspace: You should select workspace which you should store.
    - Capabilities: Both of `Read`, `Update` and `Insert` content abilities shoud checked.
2. Duplicate database by click <kbd>Duplicate</kbd> at the top right postion of <[Movie](https://lizheming.notion.site/d8a363df3ca84ca89ef52208ad874e3b) | [Book](https://lizheming.notion.site/488c17fd89fb424591f68f7cfb029020) | [Music](https://lizheming.notion.site/d80ca60213c54ab99c4376caec0be9d7)> page.
3. Share database to your Integration by inviting it with <kbd>Share</kbd> - <kbd>Invite</kbd> at the top right postion. And you can get database id, the first random string from url.
4. Copy as `.drone.yml` file into your repo. Then set a `@houly` schedule cronjob at drone web page.

```yml
# .drone.yml
kind: pipeline
type: docker
name: default

clone:
  disable: true

steps:
- name: douban
  image: lizheming/drone-doumark
  settings:
    id: lizheming
    type: movie
    format: notion
    notion_token: xxxxxx
    dir: xxxxxx
```

RUN with docker directly:

```
docker run --rm \
  -e PLUGIN_ID=lizheming
  -e PLUGIN_TYPE=movie
  -e PLUGIN_FORMAT=notion
  -e PLUGIN_NOTION_TOKEN=xxxxxx
  -e PLUGIN_DIR=xxxxxx
  lizheming/drone-doumark
```

### Sync to NeoDB

1. Create a NeoDB Access Token at [NeoDB API Developer Console](https://neodb.social/developer/).


```yml
# .drone.yml
kind: pipeline
type: docker
name: default

clone:
  disable: true

steps:
- name: douban
  image: lizheming/drone-doumark
  settings:
    id: lizheming
    type: movie
    format: neodb
    neodb_token: xxxxx
```

RUN with docker directly:

```
docker run --rm \
  -e PLUGIN_ID=lizheming
  -e PLUGIN_TYPE=movie
  -e PLUGIN_FORMAT=neodb
  -e PLUGIN_NEODB_TOKEN=xxxxxx
  lizheming/drone-doumark
```
### Poster hosting

New CSV rows, JSON records, and Notion pages use a separate public image host and a fill endpoint:

| Option | Drone/CLI environment | Default |
| --- | --- | --- |
| `posterBaseUrl` | `PLUGIN_POSTER_BASE_URL` | `https://dou-img.imnerd.org` |
| `posterFetchAPI` | `PLUGIN_POSTER_FETCH_API` | `https://fetch-dou-img.imnerd.org` |

`DOUBAN_POSTER_BASE_URL` and `DOUBAN_POSTER_FETCH_API` are also supported.
Both prefixes receive the same path, e.g. `/movie/35337634.jpg`. Doumark
checks the public host with HEAD, calls the fill API with GET only on a 404,
and checks the public host again before writing the direct URL. The API must
finish publishing the image before returning success. Use the default cache
key that includes query parameters so existence probes do not populate the
visitor URL's negative cache.

If the cover cannot be verified, the default public URL is saved and mark
sync continues. Existing records are not rewritten or backfilled. Set the fill
endpoint to an empty value to disable filling. NeoDB stores marks against
catalog items and manages their covers itself, so these options do not apply there.

Running from source requires Node.js 22 or later. Docker users do not need to install Node.js separately.

### Standalone binary

Run `npm ci` and `npm run build` with Node.js 22 or later to produce
`dist/doumark`, a standalone Node.js 22 executable for Alpine Linux x64.
The Docker release uses standalone executables on Alpine for AMD64 and ARM64.
For ARMv7, where pkg does not provide a Node.js 22 Alpine target, it keeps the
Node.js image. All three use the same `/bin/doumark` entry point.

To build the AMD64 Docker image locally after `npm run build`, run
`cp dist/doumark dist/doumark-amd64` and `docker build --platform linux/amd64 .`.
