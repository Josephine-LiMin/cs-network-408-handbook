import {
  createSession,
  errorResponse,
  hashPassword,
  jsonResponse,
  timingSafeEqualHex,
} from '../_utils.js';

export async function onRequestPost({ request, env }) {
  if (!env || !env.DB) {
    return errorResponse('未配置 Cloudflare D1 数据库绑定 (DB)', 503);
  }

  let body;
  try {
    body = await request.json();
  } catch (_) {
    return errorResponse('无效的 JSON 请求体', 400);
  }

  const username = (body.username || '').trim();
  const password = body.password || '';

  if (!username || !password) {
    return errorResponse('请输入用户名和密码', 400);
  }

  const user = await env.DB.prepare(
    'SELECT id, username, password_hash, password_salt FROM users WHERE username = ?'
  )
    .bind(username)
    .first();

  if (!user) {
    return errorResponse('用户名或密码错误', 401);
  }

  const computedHash = await hashPassword(password, user.password_salt);
  if (!timingSafeEqualHex(computedHash, user.password_hash)) {
    return errorResponse('用户名或密码错误', 401);
  }

  const token = await createSession(env.DB, user.id);

  return jsonResponse({
    token,
    user: { id: user.id, username: user.username },
  });
}
