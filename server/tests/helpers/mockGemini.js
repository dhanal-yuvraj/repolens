'use strict';

function createMockGemini({ status = 200, text = '## Summary\nA demo project.', body } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    const payload = body ?? (status === 200 ? { candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] } : { error: { message: 'err' } });
    return new Response(JSON.stringify(payload), { status, headers: { 'content-type': 'application/json' } });
  };
  return { fetchImpl, calls };
}

module.exports = { createMockGemini };
