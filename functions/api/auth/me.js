import { jsonResponse, requireAuth } from '../_utils.js';

export async function onRequestGet(context) {
  const auth = await requireAuth(context);
  if (auth.error) return auth.error;

  return jsonResponse({ user: auth.user });
}
