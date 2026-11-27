import test from 'node:test';
import assert from 'node:assert/strict';
import { recognizeOpenAI } from '../server/openai.js';

test('receipt recognition uses a Worker-supported redirect policy and rejects redirects', async () => {
  const request = new Request('https://example.test/api/recognitions', {
    method: 'POST',
    headers: { 'content-type': 'image/jpeg' },
    body: Uint8Array.of(255, 216, 255)
  });
  let redirectMode;
  const response = await recognizeOpenAI(request, 'test', async (_url, options) => {
    redirectMode = options.redirect;
    return Response.redirect('https://example.test/elsewhere', 307);
  });
  assert.equal(redirectMode, 'manual');
  assert.equal((await response.json()).code, 'AI_UPSTREAM');
});
