import { errorResponse, jsonResponse, requireAuth } from '../_utils.js';

export async function onRequestPost(context) {
  const auth = await requireAuth(context);
  if (auth.error) return auth.error;

  let body;
  try {
    body = await context.request.json();
  } catch (_) {
    return errorResponse('无效的 JSON 同步数据', 400);
  }

  const userId = auth.user.id;
  const statements = [];

  // 1. 合并小节进度（按 updated_at 取最新）
  const sections = body.sections || {};
  for (const [sectionId, sec] of Object.entries(sections)) {
    const completed = sec.completed ? 1 : 0;
    const updatedAt = Number(sec.updatedAt) || Date.now();
    statements.push(
      auth.db
        .prepare(
          `INSERT INTO section_progress (user_id, section_id, completed, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(user_id, section_id) DO UPDATE SET
             completed = CASE WHEN excluded.updated_at >= section_progress.updated_at THEN excluded.completed ELSE section_progress.completed END,
             updated_at = MAX(section_progress.updated_at, excluded.updated_at)`
        )
        .bind(userId, sectionId, completed, updatedAt)
    );
  }

  // 2. 合并题目答题记录（永久保留 ever_wrong = ever_wrong OR excluded.ever_wrong）
  const questions = body.questions || {};
  for (const [qid, q] of Object.entries(questions)) {
    const answered = q.answered ? 1 : 0;
    const lastAnswer = q.lastAnswer || null;
    const correctAnswer = q.correctAnswer || '';
    const status = q.status || 'unanswered';
    const attemptCount = Number(q.attemptCount) || 0;
    const everWrong = q.everWrong ? 1 : 0;
    const lastAnsweredAt = q.lastAnsweredAt || null;
    const updatedAt = Number(q.updatedAt) || Date.now();

    statements.push(
      auth.db
        .prepare(
          `INSERT INTO question_records
             (user_id, question_id, answered, last_answer, correct_answer, status, attempt_count, ever_wrong, last_answered_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(user_id, question_id) DO UPDATE SET
             answered = MAX(question_records.answered, excluded.answered),
             last_answer = CASE WHEN excluded.updated_at >= question_records.updated_at THEN excluded.last_answer ELSE question_records.last_answer END,
             correct_answer = CASE WHEN excluded.correct_answer != '' THEN excluded.correct_answer ELSE question_records.correct_answer END,
             status = CASE WHEN excluded.updated_at >= question_records.updated_at THEN excluded.status ELSE question_records.status END,
             attempt_count = MAX(question_records.attempt_count, excluded.attempt_count),
             ever_wrong = MAX(question_records.ever_wrong, excluded.ever_wrong),
             last_answered_at = CASE WHEN excluded.updated_at >= question_records.updated_at THEN excluded.last_answered_at ELSE question_records.last_answered_at END,
             updated_at = MAX(question_records.updated_at, excluded.updated_at)`
        )
        .bind(userId, qid, answered, lastAnswer, correctAnswer, status, attemptCount, everWrong, lastAnsweredAt, updatedAt)
    );
  }

  // 3. 合并用户笔记
  const notes = body.notes || {};
  for (const [qid, n] of Object.entries(notes)) {
    const text = typeof n === 'string' ? n : (n.text || '');
    const updatedAt = (typeof n === 'object' && Number(n.updatedAt)) || Date.now();
    statements.push(
      auth.db
        .prepare(
          `INSERT INTO user_notes (user_id, question_id, note_text, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(user_id, question_id) DO UPDATE SET
             note_text = CASE WHEN excluded.updated_at >= user_notes.updated_at THEN excluded.note_text ELSE user_notes.note_text END,
             updated_at = MAX(user_notes.updated_at, excluded.updated_at)`
        )
        .bind(userId, qid, text, updatedAt)
    );
  }

  // D1 batch 执行（分批每 80 条防止超限）
  const CHUNK_SIZE = 80;
  for (let i = 0; i < statements.length; i += CHUNK_SIZE) {
    await auth.db.batch(statements.slice(i, i + CHUNK_SIZE));
  }

  return jsonResponse({
    ok: true,
    syncedSections: Object.keys(sections).length,
    syncedQuestions: Object.keys(questions).length,
    syncedNotes: Object.keys(notes).length,
  });
}
