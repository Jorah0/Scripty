/* One local AI at a time on this PC. Denwright keeps the line that every tool it starts waits in; what a tool runs itself (sounds) takes a turn
   there while it does. A connection that says "turn" is a place: a byte comes when it is our turn, and closing it ends the turn, also when this program dies.
   Without Denwright nothing waits. */
'use strict';
const net = require('net');
async function aiTurn(work, at = process.env.DENWRIGHT_AI_TURN) {
  const port = Number(/^127\.0\.0\.1:(\d{1,5})$/.exec(at || '')?.[1]);
  const line = port > 0 && port < 65536 ? net.connect(port, '127.0.0.1') : null;
  line?.write('turn\n');
  if (line) await new Promise(go => { for (const e of ['data', 'end', 'close', 'error']) line.on(e, go); }); // closed or refused: Denwright is, and nobody waits
  try { return await work(); } finally { line?.destroy(); }
}
module.exports = { aiTurn };
