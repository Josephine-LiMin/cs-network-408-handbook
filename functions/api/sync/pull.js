import { jsonResponse, requireAuth } from '../_utils.js';

export async function onRequestGet(context) {
  const auth = await requireAuth(context);
  if (auth.error) return auth.error;

  const userId = auth.user.id;

  const [secRes, qRes, noteRes] = await Promise.all([
    auth.db
      .prepare('SELECT section_id, completed, updated_at FROM section_progress WHERE user_id = ?')
      .bind(userId)
      .all(),
    auth.db
      .prepare(
        `SELECT question_id, answered, last_answer, correct_answer, status, attempt_count, ever_wrong, last_answered_at, updated_at
         FROM question_records WHERE user_id = ?`
      )
      .bind(userId)
      .all(),
    auth.db
      .prepare('SELECT question_id, note_text, updated_at FROM user_notes WHERE user_id = ?')
      .bind(userId)
      .all(),
  ]);

  const sections = {};
  for (const row of secRes.results || []) {
    sections[row.section_id] = {
      completed: Boolean(row.completed),
      updatedAt: row.updated_at,
    };
  }

  const questions = {};
  for (const row of qRes.results || []) {
    questions[row.question_id] = {
      answered: Boolean(row.answered),
      lastAnswer: row.last_answer || null,
      correctAnswer: row.correct_answer || '',
      status: row.status || 'unanswered',
      attemptCount: row.attempt_count || 0,
      everWrong: Boolean(row.ever_wrong),
      lastAnsweredAt: row.last_answered_at || null,
      updatedAt: row.updated_at || 0,
    };
  }

  const notes = {};
  for (const row of noteRes.results || []) {
    notes[row.question_id] = {
      text: row.note_text || '',
      updatedAt: row.updated_at || 0,
    };
  }

  return jsonResponse({
    version: 2,
    sections,
    questions,
    notes,
  });
}
