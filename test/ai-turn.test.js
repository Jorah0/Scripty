'use strict';
const test = require('node:test');
const assert = require('node:assert');
const net = require('net');
const { once } = require('events');
const { aiTurn } = require('../src/core/ai-turn.js');

async function line(t) {
  const s = net.createServer().listen(0, '127.0.0.1');
  await once(s, 'listening');
  t.after(() => s.close());
  return { at: '127.0.0.1:' + s.address().port, place: once(s, 'connection').then(([c]) => c.on('error', () => {})), s };
}

test('a turn is waited for, held while the work runs, and given back, also when it fails', async t => {
  const { at, place } = await line(t);
  let began = false, finish;
  const work = aiTurn(() => { began = true; return new Promise((_, no) => { finish = no; }); }, at);
  const c = await place;
  assert.equal(String((await once(c, 'data'))[0]), 'turn\n');
  const gone = once(c.resume(), 'end');
  await new Promise(r => setTimeout(r, 200));
  assert.equal(began, false);
  c.write(Buffer.from([1]));
  while (!began) await new Promise(r => setTimeout(r, 10));
  assert.equal(c.readableEnded, false);
  finish(new Error('no memory'));
  await assert.rejects(work, /no memory/);
  await gone;
});

test('Denwright closed, before or while it waits: the work goes on', async t => {
  const { at, place, s } = await line(t);
  const work = aiTurn(async () => 'made', at);
  (await place).destroy();
  assert.equal(await work, 'made');
  s.close();
  await once(s, 'close');
  for (const x of [at, '', undefined, 'example.com:80', '127.0.0.1:99999']) assert.equal(await aiTurn(async () => 'made', x), 'made');
});
