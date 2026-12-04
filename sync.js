/**
 * sync.js: 学习进度存储引擎、离线缓冲、冲突合并与双模云同步（GitHub Gist + Cloudflare D1）
 */

(function (global) {
  'use strict';

  const STORAGE_KEY = 'net_handbook_progress_v1';
  const AUTH_TOKEN_KEY = 'net_handbook_d1_token_v1';
  const GIST_FILENAME = '408_network_handbook_progress.json';

  function createEmptyStore() {
    return {
      version: 2,
      theme: 'dark',
      lastChapterId: 'ch01',
      sections: {},   // { [sectionId]: { completed: boolean, updatedAt: number } }
      questions: {},  // { [qid]: { answered, lastAnswer, correctAnswer, status, attemptCount, everWrong, lastAnsweredAt, updatedAt } }
      notes: {},      // { [qid]: { text: string, updatedAt: number } }
      pendingSync: false,
      gist: {
        token: '',
        gistId: '',
        autoSync: true,
        lastSyncAt: null,
      },
      d1: {
        username: null,
        lastSyncAt: null,
        backendAvailable: null,
      },
    };
  }

  let store = createEmptyStore();
  let autoSyncTimer = null;
  let onStateChangeCallback = null;

  function loadLocal() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        store = Object.assign(createEmptyStore(), parsed);
        store.gist = Object.assign(createEmptyStore().gist, parsed.gist || {});
        store.d1 = Object.assign(createEmptyStore().d1, parsed.d1 || {});
        store.sections = parsed.sections || {};
        store.questions = parsed.questions || {};
        store.notes = parsed.notes || {};
      }
    } catch (err) {
      console.error('读取本地缓存失败:', err);
    }
    return store;
  }

  function saveLocal() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch (err) {
      console.error('写入本地缓存失败:', err);
    }
  }

  /**
   * 核心冲突合并算法：按记录级 updatedAt 合并，同时永久保留曾经答错标记 (everWrong)
   */
  function mergeProgressData(localData, remoteData) {
    if (!remoteData || typeof remoteData !== 'object') return localData;

    const mergedSections = { ...(localData.sections || {}) };
    const remoteSecs = remoteData.sections || {};
    for (const [sid, rSec] of Object.entries(remoteSecs)) {
      const lSec = mergedSections[sid];
      if (!lSec || (rSec.updatedAt || 0) >= (lSec.updatedAt || 0)) {
        mergedSections[sid] = {
          completed: !!rSec.completed,
          updatedAt: rSec.updatedAt || Date.now(),
        };
      }
    }

    const mergedQuestions = { ...(localData.questions || {}) };
    const remoteQs = remoteData.questions || {};
    for (const [qid, rQ] of Object.entries(remoteQs)) {
      const lQ = mergedQuestions[qid];
      if (!lQ) {
        mergedQuestions[qid] = { ...rQ };
      } else {
        const takeRemote = (rQ.updatedAt || 0) >= (lQ.updatedAt || 0);
        const primary = takeRemote ? rQ : lQ;
        mergedQuestions[qid] = {
          answered: Boolean(lQ.answered || rQ.answered),
          lastAnswer: primary.lastAnswer || null,
          correctAnswer: primary.correctAnswer || lQ.correctAnswer || rQ.correctAnswer || '',
          status: primary.status || 'unanswered',
          attemptCount: Math.max(lQ.attemptCount || 0, rQ.attemptCount || 0),
          everWrong: Boolean(lQ.everWrong || rQ.everWrong),
          lastAnsweredAt: primary.lastAnsweredAt || null,
          updatedAt: Math.max(lQ.updatedAt || 0, rQ.updatedAt || 0),
        };
      }
    }

    const mergedNotes = { ...(localData.notes || {}) };
    const remoteNotes = remoteData.notes || {};
    for (const [qid, rNote] of Object.entries(remoteNotes)) {
      const lNote = mergedNotes[qid];
      // 兼容旧字符串格式或带 updatedAt 的对象格式
      const rObj = typeof rNote === 'string' ? { text: rNote, updatedAt: 1 } : rNote;
      const lObj = typeof lNote === 'string' ? { text: lNote, updatedAt: 1 } : lNote;
      if (!lObj || (rObj.updatedAt || 0) >= (lObj.updatedAt || 0)) {
        mergedNotes[qid] = {
          text: rObj.text || '',
          updatedAt: rObj.updatedAt || Date.now(),
        };
      }
    }

    localData.sections = mergedSections;
    localData.questions = mergedQuestions;
    localData.notes = mergedNotes;
    return localData;
  }

  function exportSyncPayload() {
    return {
      version: 2,
      app: '408-network-handbook',
      exportedAt: new Date().toISOString(),
      sections: store.sections,
      questions: store.questions,
      notes: store.notes,
    };
  }

  // =========================================================================
  // 1. 数据修改 API（章节小节进度、题目记录、笔记）
  // =========================================================================

  function isSectionCompleted(sectionId) {
    return !!(store.sections[sectionId] && store.sections[sectionId].completed);
  }

  function setSectionCompleted(sectionId, completed) {
    store.sections[sectionId] = {
      completed: !!completed,
      updatedAt: Date.now(),
    };
    markDirtyAndScheduleSync();
  }

  function setChapterSectionsCompleted(sectionIds, completed) {
    const now = Date.now();
    sectionIds.forEach((sid) => {
      store.sections[sid] = { completed: !!completed, updatedAt: now };
    });
    markDirtyAndScheduleSync();
  }

  function getQuestionRecord(qid, correctAnswer) {
    return (
      store.questions[qid] || {
        answered: false,
        lastAnswer: null,
        correctAnswer: correctAnswer || '',
        status: 'unanswered',
        attemptCount: 0,
        everWrong: false,
        lastAnsweredAt: null,
        updatedAt: 0,
      }
    );
  }

  function recordQuestionAttempt(qid, selectedOption, correctAnswer) {
    const prev = getQuestionRecord(qid, correctAnswer);
    const isCorrect = selectedOption === correctAnswer;
    const now = Date.now();
    const iso = new Date(now).toISOString();

    store.questions[qid] = {
      answered: true,
      lastAnswer: selectedOption,
      correctAnswer: correctAnswer,
      status: isCorrect ? 'correct' : 'wrong',
      attemptCount: (prev.attemptCount || 0) + 1,
      everWrong: Boolean(prev.everWrong || !isCorrect),
      lastAnsweredAt: iso,
      updatedAt: now,
    };

    markDirtyAndScheduleSync();
    return store.questions[qid];
  }

  function getNote(qid) {
    const item = store.notes[qid];
    if (!item) return '';
    return typeof item === 'string' ? item : (item.text || '');
  }

  function saveNote(qid, text) {
    store.notes[qid] = {
      text: text || '',
      updatedAt: Date.now(),
    };
    markDirtyAndScheduleSync();
  }

  function markDirtyAndScheduleSync() {
    store.pendingSync = true;
    saveLocal();
    notifyStateChange();
    scheduleAutoSync();
  }

  function scheduleAutoSync() {
    if (autoSyncTimer) clearTimeout(autoSyncTimer);
    autoSyncTimer = setTimeout(() => {
      runBackgroundSync();
    }, 1800);
  }

  async function runBackgroundSync() {
    if (!navigator.onLine) {
      updateHeaderSyncUI('pending', '离线缓存(待同步)');
      return;
    }

    let syncedAny = false;
    let hadError = false;

    // 渠道 A：若已登录 Cloudflare D1 账号，优先同步到 D1
    const d1Token = localStorage.getItem(AUTH_TOKEN_KEY);
    if (d1Token && store.d1.username) {
      try {
        await syncWithD1(true);
        syncedAny = true;
      } catch (e) {
        hadError = true;
        console.warn('D1 自动同步失败，已保留在本地待同步队列:', e.message);
      }
    }

    // 渠道 B：若配置了 GitHub Gist 且开启自动同步
    if (store.gist.token && store.gist.gistId && store.gist.autoSync) {
      try {
        await pushToGist(true);
        syncedAny = true;
      } catch (e) {
        hadError = true;
        console.warn('Gist 自动同步失败，已保留在本地待同步队列:', e.message);
      }
    }

    if (syncedAny && !hadError) {
      store.pendingSync = false;
      saveLocal();
      updateHeaderSyncUI('synced', '云端已同步');
    } else if (hadError) {
      updateHeaderSyncUI('error', '同步异常(已本地保存)');
    } else {
      updateHeaderSyncUI('idle', '本地缓存');
    }
    notifyStateChange();
  }

  // =========================================================================
  // 2. GitHub Gist (GIS) 云同步实现
  // =========================================================================

  async function pushToGist(silent = false) {
    const token = (store.gist.token || '').trim();
    if (!token) throw new Error('请先输入 GitHub Personal Access Token (需要 gist 权限)');

    // 若已有 gistId，先拉取并合并避免覆盖另一台设备进度
    if (store.gist.gistId) {
      try {
        const existing = await fetchGistContent(token, store.gist.gistId);
        if (existing) {
          mergeProgressData(store, existing);
        }
      } catch (e) {
        // 如果 Gist 被删或网络暂不可达，仍尝试继续上传或抛错
        if (!e.message.includes('404')) throw e;
      }
    }

    const payload = exportSyncPayload();
    const body = {
      description: '计算机网络零基础学习手册 · 408 学习进度云端存档',
      public: false,
      files: {
        [GIST_FILENAME]: {
          content: JSON.stringify(payload, null, 2),
        },
      },
    };

    const url = store.gist.gistId
      ? `https://api.github.com/gists/${encodeURIComponent(store.gist.gistId)}`
      : 'https://api.github.com/gists';
    const method = store.gist.gistId ? 'PATCH' : 'POST';

    const res = await fetch(url, {
      method,
      headers: {
        Authorization: `token ${token}`,
        Accept: 'application/vnd.github.v3+json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      let msg = res.statusText;
      try {
        const errJson = await res.json();
        msg = errJson.message || msg;
      } catch (_) {}
      throw new Error(`GitHub Gist API 错误 (${res.status}): ${msg}`);
    }

    const data = await res.json();
    store.gist.gistId = data.id;
    store.gist.lastSyncAt = new Date().toLocaleString();
    store.pendingSync = false;
    saveLocal();
    updateHeaderSyncUI('synced', 'Gist 已同步');
    notifyStateChange();
    return data.id;
  }

  async function fetchGistContent(token, gistId) {
    const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
      headers: {
        Authorization: `token ${token}`,
        Accept: 'application/vnd.github.v3+json',
      },
    });
    if (!res.ok) {
      throw new Error(`拉取 Gist 失败 (${res.status}): ${res.statusText}`);
    }
    const gistObj = await res.json();
    const file = gistObj.files && gistObj.files[GIST_FILENAME];
    if (!file || !file.content) {
      return null;
    }
    return JSON.parse(file.content);
  }

  async function pullFromGist() {
    const token = (store.gist.token || '').trim();
    const gistId = (store.gist.gistId || '').trim();
    if (!token || !gistId) throw new Error('请填写完整的 Token 与 Gist ID');

    const remoteData = await fetchGistContent(token, gistId);
    if (!remoteData) {
      throw new Error(`该 Gist 中尚未包含 ${GIST_FILENAME} 存档文件`);
    }

    mergeProgressData(store, remoteData);
    store.gist.lastSyncAt = new Date().toLocaleString();
    store.pendingSync = false;
    saveLocal();
    updateHeaderSyncUI('synced', 'Gist 已同步');
    notifyStateChange();
    return store;
  }

  // =========================================================================
  // 3. Cloudflare D1 + Pages Functions 账号同步实现
  // =========================================================================

  async function checkD1Availability() {
    try {
      const res = await fetch('/api/health', { method: 'GET' });
      if (!res.ok) {
        store.d1.backendAvailable = false;
        return { available: false, reason: `HTTP ${res.status}` };
      }
      const data = await res.json();
      store.d1.backendAvailable = Boolean(data && data.ok && data.d1Configured);
      return {
        available: store.d1.backendAvailable,
        reason: data.d1Configured ? 'D1 数据库已就绪' : 'Pages Functions 运行中，但未绑定 D1 数据库 (DB)',
      };
    } catch (err) {
      store.d1.backendAvailable = false;
      return { available: false, reason: '当前为纯静态/本地环境，未检测到 Cloudflare Functions API' };
    }
  }

  async function apiRequest(path, options = {}) {
    const token = localStorage.getItem(AUTH_TOKEN_KEY);
    const headers = {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    const res = await fetch(path, { ...options, headers });
    const text = await res.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch (_) {
      throw new Error(`服务端返回非 JSON 响应 (${res.status})`);
    }
    if (!res.ok || data.error) {
      throw new Error(data.error || `请求失败 (${res.status})`);
    }
    return data;
  }

  async function d1Register(username, password) {
    const data = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    localStorage.setItem(AUTH_TOKEN_KEY, data.token);
    store.d1.username = data.user.username;
    saveLocal();
    await syncWithD1(true);
    return data.user;
  }

  async function d1Login(username, password) {
    const data = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    localStorage.setItem(AUTH_TOKEN_KEY, data.token);
    store.d1.username = data.user.username;
    saveLocal();
    await syncWithD1(true);
    return data.user;
  }

  async function d1Logout() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch (_) {}
    localStorage.removeItem(AUTH_TOKEN_KEY);
    store.d1.username = null;
    store.d1.lastSyncAt = null;
    saveLocal();
    updateHeaderSyncUI('idle', '本地缓存');
    notifyStateChange();
  }

  async function d1RestoreSession() {
    const token = localStorage.getItem(AUTH_TOKEN_KEY);
    if (!token) return null;
    try {
      const data = await apiRequest('/api/auth/me', { method: 'GET' });
      store.d1.username = data.user.username;
      store.d1.backendAvailable = true;
      saveLocal();
      await syncWithD1(true);
      return data.user;
    } catch (e) {
      if (e.message.includes('401') || e.message.includes('未登录') || e.message.includes('失效')) {
        localStorage.removeItem(AUTH_TOKEN_KEY);
        store.d1.username = null;
        saveLocal();
      }
      return null;
    }
  }

  async function syncWithD1(silent = false) {
    const token = localStorage.getItem(AUTH_TOKEN_KEY);
    if (!token) throw new Error('请先登录 Cloudflare 同步账号');

    // 1. 先拉取云端数据并与本地合并
    const remote = await apiRequest('/api/sync/pull', { method: 'GET' });
    mergeProgressData(store, remote);

    // 2. 将合并后的完整状态推回云端 D1
    await apiRequest('/api/sync/push', {
      method: 'POST',
      body: JSON.stringify(exportSyncPayload()),
    });

    store.d1.lastSyncAt = new Date().toLocaleString();
    store.pendingSync = false;
    saveLocal();
    updateHeaderSyncUI('synced', `D1 已同步 (${store.d1.username})`);
    notifyStateChange();
    return store;
  }

  function updateHeaderSyncUI(mode, text) {
    const dot = document.getElementById('header-sync-dot');
    const lbl = document.getElementById('header-sync-text');
    if (dot) {
      dot.className = 'sync-dot';
      if (mode === 'synced') dot.classList.add('synced');
      else if (mode === 'pending') dot.classList.add('pending');
      else if (mode === 'error') dot.classList.add('error');
    }
    if (lbl && text) {
      lbl.textContent = text;
    }
  }

  function notifyStateChange() {
    if (typeof onStateChangeCallback === 'function') {
      onStateChangeCallback(store);
    }
  }

  function initSyncEngine(onChange) {
    onStateChangeCallback = onChange;
    loadLocal();

    if (store.d1.username && localStorage.getItem(AUTH_TOKEN_KEY)) {
      updateHeaderSyncUI('pending', `D1 (${store.d1.username})`);
    } else if (store.gist.token && store.gist.gistId) {
      updateHeaderSyncUI('synced', 'Gist 已配置');
    } else {
      updateHeaderSyncUI('idle', '本地缓存');
    }

    // 恢复网络时自动补偿同步
    window.addEventListener('online', () => {
      if (store.pendingSync) {
        runBackgroundSync();
      }
    });

    window.addEventListener('offline', () => {
      updateHeaderSyncUI('pending', '离线模式');
    });

    // 若已配置 D1 token，后台尝试恢复会话并拉取最新进度
    if (localStorage.getItem(AUTH_TOKEN_KEY)) {
      d1RestoreSession().catch(() => {});
    }
  }

  global.ProgressSync = {
    init: initSyncEngine,
    getStore: () => store,
    saveLocal,
    isSectionCompleted,
    setSectionCompleted,
    setChapterSectionsCompleted,
    getQuestionRecord,
    recordQuestionAttempt,
    getNote,
    saveNote,
    exportSyncPayload,
    mergeProgressData,
    pushToGist,
    pullFromGist,
    checkD1Availability,
    d1Register,
    d1Login,
    d1Logout,
    syncWithD1,
    resetAll: () => {
      const theme = store.theme;
      store = createEmptyStore();
      store.theme = theme;
      localStorage.removeItem(AUTH_TOKEN_KEY);
      saveLocal();
      updateHeaderSyncUI('idle', '本地缓存');
      notifyStateChange();
    },
  };
})(window);
