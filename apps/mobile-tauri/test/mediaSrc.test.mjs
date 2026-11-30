import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveMediaSrc } from '../src/lib/resolveMediaSrc.ts';

const apiOrigin = 'https://api.example.test';
const mediaPath = '/api/media/id';

test('native media uses the API origin without duplicating /api', () => {
  assert.equal(resolveMediaSrc(mediaPath, apiOrigin), 'https://api.example.test/api/media/id');
});

test('hosted media stays relative when the API origin is empty', () => {
  assert.equal(resolveMediaSrc(mediaPath, ''), mediaPath);
});

for (const [kind, src] of [
  ['absolute HTTPS URL', 'https://cdn.example.test/api/media/id'],
  ['blob URL', 'blob:https://app.example.test/7e0057d8-6dee-4901-b41b-a7a89dede28d'],
  ['data URI', 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='],
  ['bundled asset path', '/logo.svg'],
]) {
  test(`preserves a ${kind}`, () => {
    assert.equal(resolveMediaSrc(src, apiOrigin), src);
  });
}

test('undefined and null both yield no media source', () => {
  assert.equal(resolveMediaSrc(undefined, apiOrigin), undefined);
  assert.equal(resolveMediaSrc(null, apiOrigin), undefined);
});

test('prefixing does not promote a protocol-relative input to an external URL', () => {
  const input = '//other.example.test/api/media/id';
  const src = resolveMediaSrc(input, apiOrigin);
  // Passing non-media input through is fine; a rewrite must not select a foreign origin.
  if (src != null && src !== input) assert.equal(new URL(src, apiOrigin).origin, apiOrigin);
});

test('a double slash inside a prefixed media path cannot replace the API host', () => {
  const path = '/api/media//other.example.test/id';
  assert.equal(resolveMediaSrc(path, apiOrigin), `${apiOrigin}${path}`);
});
