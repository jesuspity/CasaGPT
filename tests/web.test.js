import test from 'node:test';
import assert from 'node:assert/strict';
import { assertPublicUrl } from '../server/lib/web.js';

test('bloqueia endereços locais, inclusive IPv6 que embute IPv4', async () => {
  for (const url of ['http://127.0.0.1/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]:11434/', 'http://[::ffff:7f00:1]/', 'http://[::7f00:1]/', 'http://[::ffff:a9fe:a9fe]/', 'http://[::ffff:c0a8:0101]/', 'http://[64:ff9b::7f00:1]/', 'http://192.168.0.1/']) {
    await assert.rejects(assertPublicUrl(url), undefined, url);
  }
});

test('aceita IPv4 público literal', async () => {
  await assert.doesNotReject(assertPublicUrl('http://93.184.215.14/'));
});
