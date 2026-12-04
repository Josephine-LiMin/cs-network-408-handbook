import { jsonResponse } from './_utils.js';

export async function onRequestGet({ env }) {
  const d1Configured = Boolean(env && env.DB);
  return jsonResponse({
    ok: true,
    service: 'network-handbook-api',
    d1Configured,
  });
}
