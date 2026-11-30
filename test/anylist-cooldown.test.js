import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AnyList from '../anylist-js/lib/index.js';

// A local stand-in for anylist.com, so no request ever reaches AnyList.
// Each test sets `status` to the code every request should get.
let server;
let base;
let hits;
let status;

before(async () => {
  server = http.createServer((req, res) => {
    hits.push(req.url);
    res.statusCode = status;
    res.end('{}');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

let cooldownFile;

beforeEach(() => {
  hits = [];
  status = 200;
  cooldownFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'anylist-cooldown-')), 'cooldown.json');
});

function makeClient(email = 'cook@example.com', file = cooldownFile) {
  const client = new AnyList({ email, password: 'pw', credentialsFile: null, cooldownFile: file });
  client.clientId = 'test-client'; // normally set by login()
  return client;
}

const getData = (client) => client.client.post('data/user-data/get', { prefixUrl: base });
const signIn = (client) => client.authClient.post('auth/token', { prefixUrl: base });

async function assertBlocked(promise) {
  await assert.rejects(promise, (error) => {
    assert.equal(error.code, 'ANYLIST_COOLDOWN');
    assert.match(error.message, /paused syncing/);
    return true;
  });
}

describe('AnyList 429 cooldown', () => {
  it('stops contacting AnyList after a 429 on a data request', async () => {
    const client = makeClient();
    status = 429;
    await assert.rejects(getData(client), /429/);

    status = 200;
    await assertBlocked(getData(client));
    await assertBlocked(signIn(client));
    assert.equal(hits.length, 1, 'only the request that got the 429 reached the server');
  });

  it('stops contacting AnyList after a 429 on sign-in', async () => {
    const client = makeClient();
    status = 429;
    await assert.rejects(signIn(client), /429/);

    status = 200;
    await assertBlocked(getData(client));
    assert.equal(hits.length, 1);
  });

  it('keeps the cooldown for a new client on the same account, e.g. the next session', async () => {
    status = 429;
    await assert.rejects(getData(makeClient()), /429/);

    status = 200;
    await assertBlocked(getData(makeClient('COOK@example.com')));
    await getData(makeClient('someone-else@example.com'));
    assert.equal(hits.length, 2, 'the other account is not blocked');
  });

  it('does not store the email in the cooldown file', async () => {
    status = 429;
    await assert.rejects(getData(makeClient()), /429/);
    assert.doesNotMatch(fs.readFileSync(cooldownFile, 'utf8'), /cook@example\.com/i);
  });

  it('lets requests through again once the cooldown has passed', async () => {
    status = 429;
    await assert.rejects(getData(makeClient()), /429/);

    const saved = JSON.parse(fs.readFileSync(cooldownFile, 'utf8'));
    for (const key of Object.keys(saved)) saved[key] = Date.now() - 1000;
    fs.writeFileSync(cooldownFile, JSON.stringify(saved));

    status = 200;
    await getData(makeClient());
    assert.equal(hits.length, 2);
  });

  it('lasts about an hour', async () => {
    status = 429;
    await assert.rejects(getData(makeClient()), /429/);
    const [until] = Object.values(JSON.parse(fs.readFileSync(cooldownFile, 'utf8')));
    const minutes = (until - Date.now()) / 60000;
    assert.ok(minutes > 59 && minutes <= 60, `cooldown is ${minutes} minutes`);
  });

  it('does not start a cooldown on other errors', async () => {
    const client = makeClient();
    status = 500;
    await assert.rejects(getData(client), /500/);

    status = 200;
    await getData(client);
    assert.equal(hits.length, 2);
    assert.equal(fs.existsSync(cooldownFile), false);
  });

  it('still blocks within the process when the cooldown file is turned off', async () => {
    const client = makeClient('cook@example.com', null);
    status = 429;
    await assert.rejects(getData(client), /429/);

    status = 200;
    await assertBlocked(getData(client));
    assert.equal(hits.length, 1);
  });
});
