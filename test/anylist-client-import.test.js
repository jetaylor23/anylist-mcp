import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import AnyListClient from '../src/anylist-client.js';

// A stand-in for the anylist-js session: the web-import endpoint returns
// `webImportRecipe`, and createRecipe records what it was given.
function clientWithWebImport(webImportRecipe) {
  const created = [];
  const client = new AnyListClient();
  client.client = {
    client: { post: async () => ({ body: Buffer.alloc(0) }) },
    protobuf: {
      PBRecipeWebImportResponse: {
        decode: () => ({ statusCode: 0, recipe: webImportRecipe }),
      },
    },
    createRecipe: async (fields) => {
      created.push(fields);
      return { ...fields, identifier: 'new-id', save: async () => {} };
    },
  };
  return { client, created };
}

describe('AnyListClient.importRecipeFromUrl (native)', () => {
  it('keeps the photos from the web-import response', async () => {
    const { client, created } = clientWithWebImport({
      name: 'Peanut Chicken',
      ingredients: [],
      preparationSteps: [],
      photoUrls: ['https://example.com/peanut-chicken.jpg'],
      photoIds: ['photo-1'],
    });

    await client.importRecipeFromUrl('https://example.com/peanut-chicken');

    assert.deepEqual(created[0].photoUrls, ['https://example.com/peanut-chicken.jpg']);
    assert.deepEqual(created[0].photoIds, ['photo-1']);
  });

  it('imports a recipe that has no photos', async () => {
    const { client, created } = clientWithWebImport({
      name: 'Plain Recipe',
      ingredients: [],
      preparationSteps: [],
    });

    const result = await client.importRecipeFromUrl('https://example.com/plain');

    assert.equal(result.method, 'native');
    assert.deepEqual(created[0].photoUrls, []);
    assert.deepEqual(created[0].photoIds, []);
  });
});
