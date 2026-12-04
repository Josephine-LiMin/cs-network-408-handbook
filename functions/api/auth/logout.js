import { jsonResponse, requireAuth } from '../_utils.js';

export async function onRequestPost(context) {
  const auth = await requireAuth(context);
  if (auth.error) return auth.error;

  await auth.db.prepare('DELETE FROM sessions WHERE token = ?').bind(auth.token).run();
  return jsonResponse({ ok: true });
}
