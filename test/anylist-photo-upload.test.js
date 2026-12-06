import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import AnyList from '../anylist-js/lib/index.js';

// Offline: the HTTP client is stubbed, so no request reaches AnyList.
function clientRecordingPosts() {
  const posts = [];
  const client = new AnyList({ email: 'cook@example.com', password: 'pw', credentialsFile: null });
  client.client = { post: async (path, options) => { posts.push({ path, body: options.body.getBuffer().toString() }); return { body: '' }; } };
  return { client, posts };
}

function formField(body, name) {
  const match = body.match(new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)`));
  return match && match[1];
}

describe('AnyList.uploadPhotoFromUrl', () => {
  it('asks AnyList to fetch the image under a new photo ID and returns that ID', async () => {
    const { client, posts } = clientRecordingPosts();

    const photoId = await client.uploadPhotoFromUrl('https://example.com/dinner.jpg');

    assert.equal(posts.length, 1);
    assert.equal(posts[0].path, 'data/photos/upload-url');
    assert.equal(formField(posts[0].body, 'photo_url'), 'https://example.com/dinner.jpg');
    assert.equal(formField(posts[0].body, 'photo_id'), photoId);
    assert.match(photoId, /^[0-9a-f]{32}$/);
  });

  it('uses a different photo ID for each upload', async () => {
    const { client } = clientRecordingPosts();

    const first = await client.uploadPhotoFromUrl('https://example.com/a.jpg');
    const second = await client.uploadPhotoFromUrl('https://example.com/b.jpg');

    assert.notEqual(first, second);
  });

  it('passes on an error from AnyList', async () => {
    const { client } = clientRecordingPosts();
    client.client.post = async () => { throw new Error('Response code 500'); };

    await assert.rejects(client.uploadPhotoFromUrl('https://example.com/a.jpg'), /500/);
  });
});
