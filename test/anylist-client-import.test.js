import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import AnyListClient from '../src/anylist-client.js';

// A local recipe site, so finding a page's photo never leaves this machine.
let server;
let base;

before(async () => {
  server = http.createServer((req, res) => {
    const image = req.url === '/with-photo' ? '"image": "https://cdn.example.com/page.jpg",' : '';
    res.setHeader('Content-Type', 'text/html');
    const times = req.url === '/with-times' ? '"prepTime": "PT10M", "cookTime": "PT1H5M",' : '';
    res.end(`<script type="application/ld+json">{"@type": "Recipe", ${image} ${times} "name": "Page Recipe", "recipeIngredient": ["1 onion"]}</script>`);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

// A stand-in for the anylist-js session. The web-import endpoint returns
// `webImportRecipe` (or fails when it is null); createRecipe and
// uploadPhotoFromUrl record what they were given.
function fakeClient(webImportRecipe, { uploadFails = false } = {}) {
  const created = [];
  const uploads = [];
  const client = new AnyListClient();
  client.client = {
    client: {
      post: async () => {
        if (!webImportRecipe) throw new Error('web import unavailable');
        return { body: Buffer.alloc(0) };
      },
    },
    protobuf: {
      PBRecipeWebImportResponse: {
        decode: () => ({ statusCode: 0, recipe: webImportRecipe }),
      },
    },
    uploadPhotoFromUrl: async (photoUrl) => {
      uploads.push(photoUrl);
      if (uploadFails) throw new Error('Response code 500');
      return 'photo-new';
    },
    createRecipe: async (fields) => {
      created.push(fields);
      return { photoIds: [], ...fields, identifier: 'new-id', save: async () => {} };
    },
  };
  return { client, created, uploads };
}

const recipe = (extra = {}) => ({ name: 'Peanut Chicken', ingredients: [], preparationSteps: [], ...extra });

describe('AnyListClient.importRecipeFromUrl photos (native)', () => {
  it('stores the photo from the web-import response and attaches it', async () => {
    const { client, created, uploads } = fakeClient(recipe({ photoUrls: ['https://cdn.example.com/import.jpg'] }));

    const result = await client.importRecipeFromUrl(`${base}/with-photo`);

    assert.deepEqual(uploads, ['https://cdn.example.com/import.jpg']);
    assert.deepEqual(created[0].photoIds, ['photo-new']);
    assert.equal(result.hasPhoto, true);
  });

  it('falls back to the photo on the recipe page', async () => {
    const { client, created, uploads } = fakeClient(recipe());

    await client.importRecipeFromUrl(`${base}/with-photo`);

    assert.deepEqual(uploads, ['https://cdn.example.com/page.jpg']);
    assert.deepEqual(created[0].photoIds, ['photo-new']);
  });

  it('keeps photos AnyList already stored instead of uploading again', async () => {
    const { client, created, uploads } = fakeClient(recipe({ photoIds: ['photo-existing'] }));

    await client.importRecipeFromUrl(`${base}/with-photo`);

    assert.deepEqual(uploads, []);
    assert.deepEqual(created[0].photoIds, ['photo-existing']);
  });

  it('imports without a photo when the page has none', async () => {
    const { client, created, uploads } = fakeClient(recipe());

    const result = await client.importRecipeFromUrl(`${base}/no-photo`);

    assert.deepEqual(uploads, []);
    assert.deepEqual(created[0].photoIds, []);
    assert.equal(result.method, 'native');
    assert.equal(result.hasPhoto, false);
  });

  it('still imports the recipe when the photo upload fails', async () => {
    const { client, created } = fakeClient(recipe(), { uploadFails: true });

    const result = await client.importRecipeFromUrl(`${base}/with-photo`);

    assert.equal(result.method, 'native');
    assert.equal(created[0].name, 'Peanut Chicken');
    assert.deepEqual(created[0].photoIds, []);
    assert.equal(result.hasPhoto, false);
  });
});

describe('AnyListClient.importRecipeFromUrl photos (normalizer fallback)', () => {
  it('stores the photo from the recipe page', async () => {
    const { client, created, uploads } = fakeClient(null);

    const result = await client.importRecipeFromUrl(`${base}/with-photo`);

    assert.equal(result.method, 'normalizer');
    assert.deepEqual(uploads, ['https://cdn.example.com/page.jpg']);
    assert.deepEqual(created[0].photoIds, ['photo-new']);
    assert.equal(result.hasPhoto, true);
  });
});

describe('AnyListClient.importRecipeFromUrl times (normalizer fallback)', () => {
  it('saves prep and cook time as whole seconds', async () => {
    const { client, created } = fakeClient(null);

    await client.importRecipeFromUrl(`${base}/with-times`);

    assert.equal(created[0].prepTime, 600);
    assert.equal(created[0].cookTime, 3900);
  });

  it('saves no times when the page lists none', async () => {
    const { client, created } = fakeClient(null);

    await client.importRecipeFromUrl(`${base}/no-photo`);

    assert.equal(created[0].prepTime ?? null, null);
    assert.equal(created[0].cookTime ?? null, null);
  });
});
