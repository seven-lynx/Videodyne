// The viewer deb (PI/P1, 2026-12-02): the desktop window on a kiosk seat, which also carries the server
// it embeds (D4). `node packaging/build-viewer.mjs --arch arm64 --dry-run` prints what it would assemble
// and writes nothing. It takes the electron-builder tree for that architecture, which packaging/prepare.cjs
// has already given the server payload, so the row it stages is the layout P3 fills in.
import { main } from './build.mjs';

process.exit(main('viewer', process.argv.slice(2)));
