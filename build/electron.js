// Starts Electron with ELECTRON_RUN_AS_NODE cleared, on any OS (npm start, npm run smoke). `set ELECTRON_RUN_AS_NODE=&&` was cmd only.
'use strict';
const { spawn } = require('child_process');

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE; // set by a parent Electron (an editor, a tool), it would make Electron run this app as plain Node
const child = spawn(require('electron'), process.argv.slice(2), { stdio: 'inherit', env });
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => child.kill(s)); // a stop sent to this starter stops Electron too
child.on('error', e => { console.error(e.message); process.exit(1); });
child.on('exit', code => process.exit(code === null ? 1 : code)); // ended by a signal: a failure
