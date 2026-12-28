const test = require('node:test');
const assert = require('node:assert/strict');
const { rewriteSdp } = require('../src/core/routing.js');
const { LiveSender, LiveReceiver, opusHigh } = require('../src/route/live.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms = 2000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(5)) if (f()) return true; return false; };

const cand = (ip, o = {}) => 'a=candidate:1 1 ' + (o.proto || 'udp') + ' 2113937151 ' + ip + ' ' + (o.port ?? 50000) + ' typ ' + (o.typ || 'host') + (o.extra || '');
const SDP = (...lines) => ['v=0', 'o=- 4611 2 IN IP4 203.0.113.5', 's=-', 't=0 0', 'a=group:BUNDLE 0', 'm=audio 50000 UDP/TLS/RTP/SAVPF 111', 'c=IN IP4 203.0.113.5', 'a=rtcp:9 IN IP4 203.0.113.5', 'a=ice-ufrag:abcd', 'a=ice-pwd:0123456789012345678901', 'a=fingerprint:sha-256 AA:BB', 'a=setup:actpass', 'a=mid:0', 'a=sendrecv', 'a=rtcp-mux', 'a=rtpmap:111 opus/48000/2', 'a=fmtp:111 minptime=10;useinbandfec=1', ...lines].join('\r\n') + '\r\n';
const addrs = t => [...t.matchAll(/a=candidate:\S+ \d+ \w+ \d+ (\S+)/g)].map(m => m[1]);

test('only the authenticated address survives in a message', () => {
  const peer = '192.168.1.9', out = rewriteSdp(SDP(cand(peer), cand('8.8.8.8'), cand('10.0.0.7'), cand('169.254.1.1'), cand('evil.example'), cand('fe80::1'), cand('2001:db8::1'), cand('0.0.0.0'), cand('127.0.0.1')), [peer]);
  assert.deepEqual(addrs(out), [peer]); assert.ok(!/203\.0\.113|8\.8\.8\.8|10\.0\.0\.7|evil/.test(out), out); assert.match(out, /^v=0\r\n/); assert.match(out, /a=fingerprint:sha-256 AA:BB/);
  assert.deepEqual(addrs(rewriteSdp(SDP(cand('6f1c2a7e-0000-4000-8000-123456789abc.local')), [peer])), [peer], 'a hidden name means the peer itself');
  assert.deepEqual(addrs(rewriteSdp(SDP(cand('192.168.1.2'), cand('10.1.1.1')), ['192.168.1.2', '10.1.1.1'])), ['192.168.1.2', '10.1.1.1'], 'this PC’s own addresses');
  for (const bad of [cand(peer, { proto: 'tcp' }), cand(peer, { typ: 'srflx', extra: ' raddr 8.8.8.8 rport 9' }), cand(peer, { typ: 'relay' }), cand(peer, { port: 0 }), cand(peer, { port: 80 }), cand(peer, { port: 99999 }), 'a=candidate:x', 'a=remote-candidates:1 8.8.8.8 9']) assert.ok(!/8\.8\.8\.8/.test(rewriteSdp(SDP(bad), [peer])) && !addrs(rewriteSdp(SDP(bad), [peer])).length, bad);
  assert.ok(!/raddr|8\.8/.test(rewriteSdp(SDP(cand(peer, { extra: ' raddr 8.8.8.8 rport 9' })), [peer])), 'nothing after the type');
  assert.equal(addrs(rewriteSdp(SDP(...Array.from({ length: 200 }, (_, i) => cand(peer, { port: 2000 + i }))), [peer])).length, 20);
});
test('anything that is not one plain audio description is refused', () => {
  const ok = ['192.168.1.9'];
  for (const bad of [null, 5, {}, '', 'x', 'v=1\r\n', SDP().replace('v=0\r\n', ''), SDP() + 'm=video 9 UDP/TLS/RTP/SAVPF 96\r\n', SDP() + 'm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n', SDP().replace('m=audio', 'm=video'), SDP('x'.repeat(40000)), SDP('a=' + 'x'.repeat(3000)), SDP('nonsense'), SDP('a=x\u0000y'), SDP('a=café'), SDP(...Array(600).fill('a=x:1'))]) assert.equal(rewriteSdp(bad, ok), '', String(bad).slice(0, 40));
  for (const none of [[], null, ['8.8.8.8'], ['evil']]) assert.equal(rewriteSdp(SDP(cand('192.168.1.9')), none), '', 'without an address of this network');
  assert.ok(rewriteSdp(SDP(), ok).endsWith('\r\n'));
});
test('opus is asked for in stereo at 256 kbit/s, once', () => {
  const x = opusHigh(SDP()); assert.match(x, /a=fmtp:111 minptime=10;useinbandfec=1;stereo=1;sprop-stereo=1;maxaveragebitrate=256000\r\n/); assert.equal(opusHigh(x), x); assert.match(opusHigh(SDP().replace(/a=fmtp[^\r]*\r\n/, '')), /a=fmtp:111 stereo=1;sprop-stereo=1;maxaveragebitrate=256000/); assert.equal(opusHigh('v=0\r\n'), 'v=0\r\n');
});

class FakeRTC {
  constructor(o) { this.o = o; this.connectionState = 'new'; this.iceGatheringState = 'complete'; this.signalingState = 'stable'; this.tracks = []; FakeRTC.all.push(this); }
  addTrack(t, s) { this.tracks.push([t, s]); } async createOffer() { return { type: 'offer', sdp: SDP() }; } async createAnswer() { return { type: 'answer', sdp: SDP() }; }
  async setLocalDescription(d) { this.localDescription = d; this.signalingState = d.type === 'offer' ? 'have-local-offer' : 'stable'; } async setRemoteDescription(d) { if (FakeRTC.refuse) throw new Error('bad'); this.remote = d; this.signalingState = 'stable'; if (d.type === 'offer' && this.ontrack) this.ontrack({ streams: [{ id: 's' }] }); }
  async getStats() { return pair(((this.remote && /a=candidate:\S+ \d udp \d+ (\S+)/.exec(this.remote.sdp)) || [])[1]); }
  go(s) { this.connectionState = s; if (this.onconnectionstatechange) this.onconnectionstatechange(); } close() { this.closed = true; this.connectionState = 'closed'; }
}
const fresh = () => { FakeRTC.all = []; FakeRTC.refuse = false; };
// A sender tries again until it is stopped, so one that a failed assertion leaves behind would keep this file running for ever.
const made = [], keep = x => { made.push(x); return x; };
test.afterEach(() => { for (const x of made.splice(0)) x.stop(); });
function sender(o) { fresh(); const sent = [], states = [], keys = []; const s = keep(new LiveSender({ RTC: FakeRTC, stream: { getAudioTracks: () => ['t'] }, send: (x, k) => { sent.push(x); keys.push(k); }, onState: x => states.push(x), connectMs: 60, retryMs: 120, ...o })); return { s, sent, states, keys }; }

test('a browser that refuses to make a connection breaks nothing', async () => {
  fresh(); class No { constructor() { throw new Error('too many'); } } const states = [], s = keep(new LiveSender({ RTC: No, stream: { getAudioTracks: () => ['t'] }, send() {}, onState: x => states.push(x), connectMs: 60, retryMs: 30 })); await s.start(); assert.equal(states.at(-1), 'failed'); assert.ok(await until(() => states.filter(x => x === 'connecting').length >= 2), 'and it is tried again later'); s.stop();
  const r = keep(new LiveReceiver({ RTC: No, answer() { throw new Error('answered'); }, play() {} })); await r.offer(SDP(), 1); assert.equal(r.pc, null); r.stop();
});
test('sender: no servers, one offer, connected', async () => {
  const x = sender(); await x.s.start(); assert.deepEqual(FakeRTC.all[0].o, { iceServers: [] }); assert.equal(x.sent.length, 1); assert.match(x.sent[0], /maxaveragebitrate=256000/); for (const k of [undefined, x.keys[0] + 1, '1']) { await x.s.answer(SDP(), k); assert.ok(!FakeRTC.all[0].remote, 'an answer to another offer'); } await x.s.answer(SDP(GOOD), x.keys[0]); FakeRTC.all[0].go('connected'); assert.deepEqual(x.states, ['connecting', 'on']); await sleep(150); assert.equal(FakeRTC.all.length, 1, 'and left alone'); assert.ok(!FakeRTC.all[0].closed); const first = FakeRTC.all[0].remote; await x.s.answer(SDP(), x.keys.at(-1)); assert.equal(FakeRTC.all[0].remote, first, 'a second answer changes nothing'); x.s.stop(); assert.ok(FakeRTC.all[0].closed); await x.s.start(); assert.equal(FakeRTC.all.length, 1, 'and it does not start again');
});
test('sender: not connected in time is said and tried again later, never sooner', async () => {
  // The times it happened, not what is true at some moment: a busy PC can look too late.
  const log = [], x = sender({ onState: s => log.push([s, performance.now()]) }); await x.s.start(); assert.ok(await until(() => log.length >= 3)); assert.deepEqual(log.slice(0, 3).map(l => l[0]), ['connecting', 'failed', 'connecting']); assert.ok(FakeRTC.all[0].closed); assert.ok(log[2][1] - log[1][1] > 110, 'not at once'); x.s.stop(); const n = FakeRTC.all.length; await sleep(300); assert.equal(FakeRTC.all.length, n, 'stopped means stopped');
});
test('sender: a connection that fails is closed and tried again; a late or second answer is ignored', async () => {
  const x = sender(); await x.s.start(); await x.s.answer(SDP(GOOD), x.keys[0]); FakeRTC.all[0].go('connected'); FakeRTC.all[0].go('failed'); assert.equal(x.states.at(-1), 'failed'); assert.ok(FakeRTC.all[0].closed); const r = FakeRTC.all[0].remote; await x.s.answer(SDP(), x.keys[0]); assert.equal(FakeRTC.all[0].remote, r); assert.ok(await until(() => FakeRTC.all.length >= 2)); assert.ok(await until(() => x.keys.length >= 2)); FakeRTC.refuse = true; await x.s.answer('junk', x.keys[1]); assert.ok(!FakeRTC.all[1].remote); assert.notEqual(x.keys[0], x.keys[1]); x.s.stop();
  const y = sender(); y.s.start(); y.s.stop(); await sleep(30); assert.equal(y.sent.length, 0, 'stopped while it was being prepared'); assert.ok(FakeRTC.all.every(p => p.closed));
});
const GOOD = 'a=candidate:1 1 udp 1 192.168.1.9 50000 typ host';
const pair = (ip, o = {}) => new Map([['t', { id: 't', type: 'transport', selectedCandidatePairId: 'p' }], ['p', { id: 'p', type: 'candidate-pair', state: 'succeeded', remoteCandidateId: 'r' }], ['r', { id: 'r', type: 'remote-candidate', candidateType: 'host', address: ip, ...o }]]);
const BAD = [['another address', () => pair('203.0.113.7', { candidateType: 'prflx' })], ['no address', () => pair('')], ['an unknown one', () => pair(undefined)], ['nothing selected', () => new Map()], ['an error', () => { throw new Error('gone'); }]];
test('sender: connected only to an address it was given, checked again and again, and refused when that cannot be told', async () => {
  // The long wait before it tries again keeps 'failed' the last state for as long as the test looks.
  const run = async (stats, lines, bad) => { const x = sender({ checkMs: 30, retryMs: 5000 }); await x.s.start(); FakeRTC.all[0].getStats = async () => stats(); await x.s.answer(SDP(...lines), x.keys[0]); FakeRTC.all[0].go('connected'); await (bad ? until(() => FakeRTC.all[0].closed) : sleep(250)); return x; };
  let x = await run(() => pair('192.168.1.9'), [GOOD]); assert.ok(!FakeRTC.all[0].closed); assert.equal(x.states.at(-1), 'on', 'control'); x.s.stop();
  for (const [what, stats] of BAD) { x = await run(stats, [GOOD], true); assert.ok(FakeRTC.all[0].closed, what); assert.equal(x.states.at(-1), 'failed', what); x.s.stop(); }
  for (const lines of [[], ['a=x a=candidate:1 1 udp 1 203.0.113.7 50000 typ host'], ['A=CANDIDATE:1 1 udp 1 203.0.113.7 50000 typ host'], ['a=candidate:1 1 udp 1 203.0.113.7 50000 typ srflx']]) { x = await run(() => pair('203.0.113.7'), lines, true); assert.ok(FakeRTC.all[0].closed, 'named only in ' + lines); x.s.stop(); }
  let ip = '192.168.1.9'; x = await run(() => pair(ip), [GOOD]); assert.ok(!FakeRTC.all[0].closed); ip = '203.0.113.7'; assert.ok(await until(() => FakeRTC.all[0].closed), 'also when it moves later'); x.s.stop();
  let n = 0; x = await run(() => (n++ < 2 ? new Map() : pair('192.168.1.9')), [GOOD]); assert.ok(!FakeRTC.all[0].closed, 'what is not known yet is asked again before it is refused'); x.s.stop();
});
test('receiver: the same', async () => {
  const run = async (stats, lines, bad) => { fresh(); let stopped = 0; const r = keep(new LiveReceiver({ RTC: FakeRTC, checkMs: 30, answer() {}, play: () => ({ volume() {}, stop: () => stopped++ }) })), p = r.offer(SDP(...lines), 1); FakeRTC.all[0].getStats = async () => stats(); await p; FakeRTC.all[0].go('connected'); await (bad ? until(() => FakeRTC.all[0].closed) : sleep(250)); return { r, stopped: () => stopped }; };
  let x = await run(() => pair('192.168.1.9'), [GOOD]); assert.ok(!FakeRTC.all[0].closed && !x.stopped(), 'control'); x.r.stop();
  for (const [what, stats] of BAD) { x = await run(stats, [GOOD], true); assert.ok(FakeRTC.all[0].closed && x.stopped() === 1, what); }
  let ip = '192.168.1.9'; x = await run(() => pair(ip), [GOOD]); assert.ok(!FakeRTC.all[0].closed); ip = '203.0.113.7'; assert.ok(await until(() => FakeRTC.all[0].closed), 'also when it moves later');
});
test('receiver: answers, plays at the volume it is told, and ends', async () => {
  fresh(); const sent = [], log = []; const r = keep(new LiveReceiver({ RTC: FakeRTC, answer: (x, k) => { sent.push(x); log.push('k' + k); }, play: s => { log.push('play ' + s.id); return { volume: v => log.push('v' + v), stop: () => log.push('stop') }; } }));
  await r.offer(SDP(), 0.5, 7); assert.deepEqual(FakeRTC.all[0].o, { iceServers: [] }); assert.deepEqual(log, ['play s', 'v0.5', 'k7']); FakeRTC.all[0].ontrack({ streams: [{ id: 'second' }] }); assert.ok(!log.includes('play second'), 'one stream, once'); assert.match(sent[0], /stereo=1/); r.volume(0.2); assert.equal(log.at(-1), 'v0.2');
  await r.offer(SDP(), 0.3); assert.ok(FakeRTC.all[0].closed && log.includes('stop'), 'a new offer replaces the old connection'); r.stop(); FakeRTC.all[1].ontrack({ streams: [{ id: 'late' }] }); assert.ok(!log.includes('play late'), 'nothing starts after the end'); assert.ok(FakeRTC.all[1].closed); assert.equal(log.filter(x => x === 'stop').length, 2); r.stop(); r.volume(1); assert.equal(log.filter(x => x === 'stop').length, 2);
  FakeRTC.refuse = true; await r.offer('junk', 1); assert.equal(sent.length, 2, 'nonsense gets no answer'); assert.ok(FakeRTC.all[2].closed);
  fresh(); const z = keep(new LiveReceiver({ RTC: FakeRTC, answer: x => sent.push(x), play: () => ({ volume() {}, stop() {} }) })), n = sent.length; z.offer(SDP(), 1); z.stop(); await sleep(30); assert.equal(sent.length, n); assert.ok(FakeRTC.all[0].closed);
});
