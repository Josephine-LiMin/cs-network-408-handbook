import {
  createSession,
  errorResponse,
  generateRandomHex,
  hashPassword,
  jsonResponse,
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

  if (!/^[a-zA-Z0-9_\u4e00-\u9fa5]{3,24}$/.test(username)) {
    return errorResponse('用户名需为 3~24 位字母、数字、下划线或中文', 400);
  }
  if (typeof password !== 'string' || password.length < 6) {
    return errorResponse('密码长度至少 6 位', 400);
  }

  const existing = await env.DB.prepare('SELECT id FROM users WHERE username = ?')
    .bind(username)
    .first();
  if (existing) {
    return errorResponse('该用户名已被注册，请直接登录或更换用户名', 409);
  }

  const userId = generateRandomHex(16);
  const salt = generateRandomHex(16);
  const passHash = await hashPassword(password, salt);
  const now = Date.now();

  await env.DB.prepare(
    'INSERT INTO users (id, username, password_hash, password_salt, created_at) VALUES (?, ?, ?, ?, ?)'
  )
    .bind(userId, username, passHash, salt, now)
    .run();

  const token = await createSession(env.DB, userId);

  return jsonResponse(
    {
      token,
      user: { id: userId, username },
    },
    201
  );
}
