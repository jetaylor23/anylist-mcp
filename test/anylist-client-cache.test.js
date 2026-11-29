import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import AnyListClient from '../src/anylist-client.js';

// Stand-in for the anylist-js session. `downloads` counts full-account
// downloads: getLists() always downloads, and the other getters download
// only when asked to refresh (as in anylist-js).
function fakeSession() {
  return {
    downloads: 0,
    lists: [{ name: 'Groceries', identifier: 'l1', items: [] }],
    getLists() {
      this.downloads++;
      this.lists = [{ name: 'Groceries', identifier: 'l1', items: [] }];
      return this.lists;
    },
    getListByName(name) {
      return this.lists.find(l => l.name === name);
    },
    async getRecipes(refresh = false) {
      if (refresh) this.downloads++;
      return [{ identifier: 'r1', name: 'Pasta' }];
    },
    async getMealPlanningCalendarEvents(refresh = false) {
      if (refresh) this.downloads++;
      this.mealPlanningCalendarEventLabels = [];
      return [];
    },
    async getRecipeCollections(refresh = false) {
      if (refresh) this.downloads++;
      return [];
    },
    async teardown() {},
  };
}

// A client that is already signed in, with a write method that needs no
// network, so tests never contact AnyList.
class TestClient extends AnyListClient {
  async createStore(name) {
    if (name === 'boom') throw new Error('write failed');
    return name;
  }
}

function signedIn() {
  const client = new TestClient({ username: 'u', password: 'p', defaultListName: 'Groceries' });
  client.client = fakeSession();
  client._fetchedAt = Date.now();
  return client;
}

describe('AnyListClient download cache', () => {
  let savedEnv;
  beforeEach(() => { savedEnv = process.env.ANYLIST_CACHE_SECONDS; delete process.env.ANYLIST_CACHE_SECONDS; });
  afterEach(() => {
    if (savedEnv === undefined) delete process.env.ANYLIST_CACHE_SECONDS;
    else process.env.ANYLIST_CACHE_SECONDS = savedEnv;
  });

  it('serves a burst of reads from one download', async () => {
    const client = signedIn();
    for (let i = 0; i < 5; i++) {
      await client.connect();
      await client.getRecipes();
      await client.getRecipeDetails('Pasta').catch(() => {});
      await client.getMealPlanEvents();
      await client.getMealPlanLabels();
      await client.getRecipeCollections();
      await client.getItems();
    }
    assert.equal(client.client.downloads, 0);
  });

  it('downloads again once the cache window has passed', async () => {
    const client = signedIn();
    await client.connect();
    client._fetchedAt = Date.now() - 11 * 60 * 1000; // older than the 10-minute default
    await client.connect();
    await client.connect();
    assert.equal(client.client.downloads, 1);
  });

  it('downloads once after a write, on the next tool call', async () => {
    const client = signedIn();
    await client.connect();
    await client.createStore('Trader Joe\'s');
    assert.equal(client.client.downloads, 0, 'the write itself does not download');
    await client.connect();
    await client.connect();
    assert.equal(client.client.downloads, 1);
  });

  it('treats a failed write as a change too', async () => {
    const client = signedIn();
    await client.connect();
    await assert.rejects(client.createStore('boom'), /write failed/);
    await client.connect();
    assert.equal(client.client.downloads, 1);
  });

  it('re-selects the target list after a refresh', async () => {
    const client = signedIn();
    await client.connect();
    const before = client.targetList;
    client._stale = true;
    await client.connect();
    assert.equal(client.targetList.name, 'Groceries');
    assert.notEqual(client.targetList, before, 'points at the rebuilt list object');
  });

  it('honors ANYLIST_CACHE_SECONDS=0 (always fresh)', async () => {
    process.env.ANYLIST_CACHE_SECONDS = '0';
    const client = signedIn();
    await client.connect();
    await client.connect();
    assert.equal(client.client.downloads, 2);
  });

  it('falls back to the default window on an invalid ANYLIST_CACHE_SECONDS', () => {
    process.env.ANYLIST_CACHE_SECONDS = 'soon';
    const client = new TestClient({});
    assert.equal(client.cacheMs, 600 * 1000);
  });

  it('does nothing before sign-in', async () => {
    const client = new TestClient({});
    await client._refreshIfStale();
    assert.equal(client.client, null);
  });
});
