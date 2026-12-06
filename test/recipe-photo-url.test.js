import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { findRecipePhotoUrl, normalizeRecipe } from '../src/recipe-normalizer.js';

// A local recipe site: each path serves the HTML in `pages`.
const pages = {};
let server;
let base;

before(async () => {
  server = http.createServer((req, res) => {
    if (!(req.url in pages)) { res.statusCode = 404; res.end(); return; }
    res.setHeader('Content-Type', 'text/html');
    res.end(pages[req.url]);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

const jsonLdPage = (recipe, head = '') => `<html><head>${head}<script type="application/ld+json">${JSON.stringify({ '@type': 'Recipe', name: 'Soup', recipeIngredient: ['1 onion'], ...recipe })}</script></head><body></body></html>`;

describe('findRecipePhotoUrl', () => {
  it('uses the JSON-LD image when it is a URL', async () => {
    pages['/string'] = jsonLdPage({ image: 'https://cdn.example.com/soup.jpg' });
    assert.equal(await findRecipePhotoUrl(`${base}/string`), 'https://cdn.example.com/soup.jpg');
  });

  it('uses the first image when JSON-LD lists several, as ImageObjects', async () => {
    pages['/objects'] = jsonLdPage({ image: [{ '@type': 'ImageObject', url: 'https://cdn.example.com/1x1.jpg' }, { url: 'https://cdn.example.com/4x3.jpg' }] });
    assert.equal(await findRecipePhotoUrl(`${base}/objects`), 'https://cdn.example.com/1x1.jpg');
  });

  it('resolves a relative image against the page', async () => {
    pages['/relative'] = jsonLdPage({ image: '/img/soup.jpg' });
    assert.equal(await findRecipePhotoUrl(`${base}/relative`), `${base}/img/soup.jpg`);
  });

  it('falls back to og:image when JSON-LD has no image', async () => {
    pages['/og'] = jsonLdPage({}, '<meta property="og:image" content="https://cdn.example.com/og.jpg?w=1200&amp;h=630">');
    assert.equal(await findRecipePhotoUrl(`${base}/og`), 'https://cdn.example.com/og.jpg?w=1200&h=630');
  });

  it('returns null when the page has no image', async () => {
    pages['/none'] = '<html><head><title>Soup</title></head></html>';
    assert.equal(await findRecipePhotoUrl(`${base}/none`), null);
  });

  it('ignores an image that is not http(s)', async () => {
    pages['/data'] = jsonLdPage({ image: 'data:image/png;base64,AAAA' });
    assert.equal(await findRecipePhotoUrl(`${base}/data`), null);
  });
});

describe('normalizeRecipe photoUrl', () => {
  it('includes the JSON-LD image as photoUrl', async () => {
    pages['/recipe'] = jsonLdPage({ image: 'https://cdn.example.com/soup.jpg' });
    const recipe = await normalizeRecipe({ url: `${base}/recipe` });
    assert.equal(recipe.photoUrl, 'https://cdn.example.com/soup.jpg');
  });
});
