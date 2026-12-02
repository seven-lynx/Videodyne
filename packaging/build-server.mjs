// The server deb (PI/P1, 2026-12-02): the headless package for a Pi. `node packaging/build-server.mjs
// --arch arm64 --dry-run` prints what it would assemble and writes nothing. Everything it decides -
// the arguments, the control file, the payload rows - comes from build.mjs, so the two artefact scripts
// cannot drift apart, and the rows it stages are the layout P2 fills in.
import { main } from './build.mjs';

process.exit(main('server', process.argv.slice(2)));
