# Third-party notices

Videodyne is distributed under the MIT license in [LICENSE](LICENSE), and the fork attribution is
in [NOTICE](NOTICE). This page lists the third-party packages that ship inside the artifacts this
repository builds: the server payload and the desktop app.

The tables below are generated from `package-lock.json` and `desktop/package-lock.json` by
`node scripts/notices.mjs`. `node scripts/notices.mjs --check` exits 1 when this page is stale or
when a shipped package names no license. Edit the generator, not the block.

<!-- BEGIN DEPENDENCIES -->
### Server payload (`package-lock.json`)

| Package | Version | License |
|---|---|---|
| `@fastify/accept-negotiator` | 2.1.2 | MIT |
| `@fastify/ajv-compiler` | 4.0.7 | MIT |
| `@fastify/deepmerge` | 3.2.4 | MIT |
| `@fastify/error` | 4.2.1 | MIT |
| `@fastify/fast-json-stringify-compiler` | 5.1.1 | MIT |
| `@fastify/forwarded` | 3.1.2 | MIT |
| `@fastify/merge-json-schemas` | 0.2.2 | MIT |
| `@fastify/proxy-addr` | 5.1.2 | MIT |
| `@fastify/send` | 4.2.0 | MIT |
| `@fastify/static` | 10.1.10 | MIT |
| `@isaacs/nonrecursive-glob-match` | 1.1.10 | BlueOak-1.0.0 |
| `@lukeed/ms` | 2.0.2 | MIT |
| `@nodable/entities` | 3.1.0 | MIT |
| `@pinojs/redact` | 0.4.0 | MIT |
| `abstract-logging` | 2.0.1 | MIT |
| `ajv` | 8.20.0 | MIT |
| `ajv-formats` | 3.0.1 | MIT |
| `anynum` | 1.0.1 | MIT |
| `atomic-sleep` | 1.0.0 | MIT |
| `avvio` | 9.3.1 | MIT |
| `balanced-match` | 4.0.4 | MIT |
| `brace-expansion` | 5.1.6 | MIT |
| `content-disposition` | 3.0.0 | MIT |
| `cookie` | 2.0.1 | MIT |
| `depd` | 2.0.0 | MIT |
| `dequal` | 2.0.3 | MIT |
| `escape-html` | 1.0.3 | MIT |
| `fast-decode-uri-component` | 1.0.1 | MIT |
| `fast-deep-equal` | 3.1.3 | MIT |
| `fast-json-stringify` | 7.2.1 | MIT |
| `fast-querystring` | 1.1.2 | MIT |
| `fast-uri` | 3.1.9 | BSD-3-Clause |
| `fast-uri` | 4.2.3 | BSD-3-Clause |
| `fast-xml-builder` | 1.3.4 | MIT |
| `fast-xml-parser` | 5.12.2 | MIT |
| `fastify` | 5.12.8 | MIT |
| `fastify-plugin` | 6.0.1 | MIT |
| `fastq` | 1.20.3 | ISC |
| `find-my-way` | 9.10.0 | MIT |
| `glob` | 14.0.9 | BlueOak-1.0.0 |
| `hls.js` | 1.7.4 | Apache-2.0 |
| `http-errors` | 2.0.1 | MIT |
| `inherits` | 2.0.4 | ISC |
| `ipaddr.js` | 2.5.0 | MIT |
| `is-unsafe` | 2.0.4 | MIT |
| `json-schema-ref-resolver` | 3.0.1 | MIT |
| `json-schema-traverse` | 1.0.0 | MIT |
| `light-my-request` | 6.8.0 | BSD-3-Clause |
| `lru-cache` | 11.5.3 | BlueOak-1.0.0 |
| `mime` | 3.0.0 | MIT |
| `minimatch` | 11.0.22 | BlueOak-1.0.0 |
| `minipass` | 7.1.3 | BlueOak-1.0.0 |
| `on-exit-leak-free` | 2.1.2 | MIT |
| `path-expression-matcher` | 1.6.2 | MIT |
| `path-scurry` | 3.0.0 | BlueOak-1.0.0 |
| `pino` | 10.4.0 | MIT |
| `pino-abstract-transport` | 3.0.0 | MIT |
| `pino-std-serializers` | 7.1.0 | MIT |
| `process-warning` | 5.1.1 | MIT |
| `quick-format-unescaped` | 4.0.4 | MIT |
| `real-require` | 1.0.0 | MIT |
| `require-from-string` | 2.0.2 | MIT |
| `ret` | 0.5.1 | MIT |
| `reusify` | 1.1.0 | MIT |
| `rfdc` | 1.4.1 | MIT |
| `safe-regex2` | 5.1.2 | MIT |
| `safe-stable-stringify` | 2.5.0 | MIT |
| `secure-json-parse` | 4.1.1 | BSD-3-Clause |
| `semver` | 7.8.6 | ISC |
| `set-cookie-parser` | 3.2.2 | MIT |
| `setprototypeof` | 1.2.0 | ISC |
| `sonic-boom` | 4.2.1 | MIT |
| `split2` | 4.2.0 | ISC |
| `statuses` | 2.0.2 | MIT |
| `strnum` | 2.5.1 | MIT |
| `thread-stream` | 4.2.0 | MIT |
| `toad-cache` | 3.7.4 | MIT |
| `toidentifier` | 1.0.1 | MIT |
| `xml-naming` | 0.3.1 | MIT |

### Desktop app (`desktop/package-lock.json`)

The production closure of `electron-updater` plus `electron`, the desktop runtime.

| Package | Version | License |
|---|---|---|
| `argparse` | 2.0.1 | Python-2.0 |
| `builder-util-runtime` | 9.7.0 | MIT |
| `debug` | 4.4.3 | MIT |
| `electron` | 33.4.11 | MIT |
| `electron-updater` | 6.8.11 | MIT |
| `fs-extra` | 10.1.0 | MIT |
| `graceful-fs` | 4.2.11 | ISC |
| `js-yaml` | 4.3.2 | MIT |
| `jsonfile` | 6.2.1 | MIT |
| `lazy-val` | 1.0.5 | MIT |
| `lodash.escaperegexp` | 4.1.2 | MIT |
| `lodash.isequal` | 4.5.0 | MIT |
| `ms` | 2.1.3 | MIT |
| `sax` | 1.6.1 | BlueOak-1.0.0 |
| `semver` | 7.7.4 | ISC |
| `tiny-typed-emitter` | 2.1.0 | MIT |
| `universalify` | 2.0.1 | MIT |
<!-- END DEPENDENCIES -->

Optional binaries that a setup or the Diagnostics tab fetches from their own pinned releases -
FFmpeg with FFprobe, yt-dlp, and Piper with its voice - are not bundled in these artifacts; their
own releases carry their licenses.
