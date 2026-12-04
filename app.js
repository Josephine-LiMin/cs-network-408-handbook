/**
 * app.js: 计算机网络零基础学习手册交互式学习与刷题平台主控逻辑
 */

(function () {
  'use strict';

  const DATA = window.HANDBOOK_DATA;
  if (!DATA) {
    alert('学习手册数据加载失败，请检查 data/handbook_data.js 是否存在！');
    return;
  }

  // =========================================================================
  // 应用状态
  // =========================================================================
  const UIState = {
    route: 'home', // 'home' | 'study' | 'practice' | 'mistakes' | 'reference'
    studyChapterId: 'ch01',
    collapsedSections: new Set(),

    // 刷题会话状态
    practice: {
      mode: 'chapter', // 'chapter' | 'section' | 'mistakes_uncorrected' | 'mistakes_all'
      label: '',
      chapterId: 'ch01',
      sectionId: null,
      questionIds: [],
      index: 0,
      selectedOption: null,
      submittedInView: false,
    },

    // 错题本筛选
    mistakesFilter: 'uncorrected', // 'uncorrected' | 'all' | 'corrected'
    mistakesChapter: 'all',
    mistakesSearch: '',

    // 速查手册
    refId: 'ch11',
    refSearch: '',
  };

  // =========================================================================
  // 安全 Markdown + LaTeX + Mermaid + Alert Callout 渲染器
  // =========================================================================
  let mermaidInitialized = false;
  let mermaidSeq = 0;

  function ensureMermaidInit() {
    if (!window.mermaid) return;
    const theme = ProgressSync.getStore().theme === 'light' ? 'default' : 'dark';
    window.mermaid.initialize({
      startOnLoad: false,
      theme: theme,
      securityLevel: 'loose',
      fontFamily: 'inherit',
    });
    mermaidInitialized = true;
  }

  function renderRichMarkdown(markdownText) {
    if (!markdownText) return '';

    const protectedBlocks = [];
    const protect = (htmlOrRaw) => {
      const idx = protectedBlocks.length;
      protectedBlocks.push(htmlOrRaw);
      return `@@PROTECTED_BLOCK_${idx}@@`;
    };

    let src = markdownText;

    // 1. 先保护 Mermaid 代码块
    src = src.replace(/```mermaid\s*\n([\s\S]*?)```/g, (_, code) => {
      const escaped = code
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      return protect(`<div class="mermaid-box"><pre class="mermaid">${escaped}</pre></div>`);
    });

    // 2. 保护普通代码块（避免里面的 $ 被当成公式）
    src = src.replace(/```([\w-]*)\s*\n([\s\S]*?)```/g, (_, lang, code) => {
      const escaped = code
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      return protect(`<pre><code class="language-${lang || 'text'}">${escaped}</code></pre>`);
    });

    // 3. 保护行内代码
    src = src.replace(/`([^`\n]+)`/g, (_, code) => {
      const escaped = code
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      return protect(`<code>${escaped}</code>`);
    });

    // 4. 保护块级 LaTeX $$...$$ 与行内 LaTeX $...$，避免 Marked 把 _ 转成 <em>
    src = src.replace(/\$\$([\s\S]*?)\$\$/g, (match) => protect(match));
    src = src.replace(/(?<!\\)\$([^\n$]+?)\$/g, (match) => protect(match));

    // 4.5 规范化真题填空占位符（如 ****__、****_、********）及中文标点紧邻的 **粗体**
    src = src.replace(/\*{4,}_{0,4}|(?<!\*)\*{4}_{1,4}/g, protect('<span class="q-blank">______</span>'));
    src = src.replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>');

    // 5. 解析 Markdown
    let html = '';
    if (window.marked && window.marked.parse) {
      html = window.marked.parse(src, { breaks: false, gfm: true });
    } else {
      html = src.replace(/\n/g, '<br>');
    }

    // 6. 还原被保护的代码块和公式块
    html = html.replace(/@@PROTECTED_BLOCK_(\d+)@@/g, (_, i) => protectedBlocks[Number(i)]);

    // 7. 转换 GitHub [!NOTE] / [!TIP] / [!IMPORTANT] / [!WARNING] / [!CAUTION] 提示框
    html = html.replace(
      /<blockquote>\s*<p>\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(?:<br\s*\/?>|\n)?([\s\S]*?)<\/blockquote>/gi,
      (_, kind, inner) => {
        const k = kind.toLowerCase();
        const labelMap = {
          note: '📌 说明',
          tip: '💡 技巧提示',
          important: '🔥 核心重点',
          warning: '⚠️ 易错警告',
          caution: '🚨 严防踩坑',
        };
        return `<div class="callout callout-${k}"><div class="callout-title">${labelMap[k] || kind}</div><p>${inner}</div>`;
      }
    );

    // 8. 包裹表格实现横向自适应滚动
    html = html.replace(/<table>([\s\S]*?)<\/table>/g, '<div class="table-wrap"><table>$1</table></div>');

    return html;
  }

  async function enhanceRenderedElement(container) {
    if (!container) return;

    // 渲染 KaTeX 数学公式
    if (window.renderMathInElement) {
      try {
        window.renderMathInElement(container, {
          delimiters: [
            { left: '$$', right: '$$', display: true },
            { left: '$', right: '$', display: false },
            { left: '\\(', right: '\\)', display: false },
            { left: '\\[', right: '\\]', display: true },
          ],
          throwOnError: false,
        });
      } catch (err) {
        console.warn('KaTeX 渲染异常:', err);
      }
    }

    // 渲染 Mermaid 图表
    if (window.mermaid) {
      const nodes = container.querySelectorAll('.mermaid:not([data-processed="true"])');
      if (nodes.length > 0) {
        if (!mermaidInitialized) ensureMermaidInit();
        try {
          nodes.forEach((n) => {
            n.id = `mermaid-svg-${++mermaidSeq}`;
          });
          await window.mermaid.run({ nodes: Array.from(nodes) });
        } catch (err) {
          console.warn('Mermaid 渲染异常:', err);
        }
      }
    }
  }

  function makeSubHeadingsCollapsible(container) {
    const h3s = container.querySelectorAll('h3');
    h3s.forEach((h3) => {
      h3.classList.add('collapsible-h3');
      const arrow = document.createElement('span');
      arrow.className = 'h3-toggle-icon';
      arrow.textContent = '▼';
      h3.prepend(arrow);

      h3.addEventListener('click', () => {
        const collapsed = h3.classList.toggle('is-collapsed');
        let el = h3.nextElementSibling;
        while (el && !['H1', 'H2', 'H3'].includes(el.tagName)) {
          el.style.display = collapsed ? 'none' : '';
          el = el.nextElementSibling;
        }
      });
    });
  }

  // =========================================================================
  // 轻提示与主题
  // =========================================================================
  function showToast(msg, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 2800);
  }

  function applyTheme(theme) {
    const store = ProgressSync.getStore();
    store.theme = theme;
    document.documentElement.setAttribute('data-theme', theme);
    const btn = document.getElementById('btn-toggle-theme');
    if (btn) btn.textContent = theme === 'dark' ? '☀️' : '🌙';
    ProgressSync.saveLocal();
    mermaidInitialized = false;
  }

  // =========================================================================
  // 统计计算引擎
  // =========================================================================
  function computeOverallStats() {
    const chapters = DATA.chapters;
    let totalSections = 0;
    let doneSections = 0;
    let doneChapters = 0;

    let totalQuestions = DATA.questionOrder.length;
    let answeredCount = 0;
    let correctCount = 0;
    let wrongCount = 0;
    let everWrongCount = 0;

    chapters.forEach((ch) => {
      const secCount = ch.sections.length;
      totalSections += secCount;
      let chSecDone = 0;
      ch.sections.forEach((s) => {
        if (ProgressSync.isSectionCompleted(s.id)) chSecDone++;
      });
      doneSections += chSecDone;
      if (secCount > 0 && chSecDone === secCount) doneChapters++;
    });

    DATA.questionOrder.forEach((qid) => {
      const q = DATA.questionsMap[qid];
      const rec = ProgressSync.getQuestionRecord(qid, q.answer);
      if (rec.answered) {
        answeredCount++;
        if (rec.status === 'correct') correctCount++;
        else if (rec.status === 'wrong') wrongCount++;
      }
      if (rec.everWrong) everWrongCount++;
    });

    const accuracy = answeredCount > 0 ? Math.round((correctCount / answeredCount) * 100) : 0;
    const secRatio = totalSections > 0 ? doneSections / totalSections : 0;
    const qRatio = totalQuestions > 0 ? answeredCount / totalQuestions : 0;
    const overallPct = Math.round(((secRatio + qRatio) / 2) * 100);

    return {
      totalChapters: chapters.length,
      doneChapters,
      totalSections,
      doneSections,
      totalQuestions,
      answeredCount,
      unansweredCount: totalQuestions - answeredCount,
      correctCount,
      wrongCount,
      everWrongCount,
      accuracy,
      overallPct,
    };
  }

  function computeListStats(qids) {
    let total = qids.length;
    let done = 0;
    let correct = 0;
    let wrong = 0;
    qids.forEach((qid) => {
      const q = DATA.questionsMap[qid];
      if (!q) return;
      const rec = ProgressSync.getQuestionRecord(qid, q.answer);
      if (rec.answered) {
        done++;
        if (rec.status === 'correct') correct++;
        else if (rec.status === 'wrong') wrong++;
      }
    });
    const unanswered = total - done;
    const accuracy = done > 0 ? Math.round((correct / done) * 100) : 0;
    return { total, done, correct, wrong, unanswered, accuracy };
  }

  // =========================================================================
  // 路由与视图切换
  // =========================================================================
  function navigateTo(route, opts = {}) {
    UIState.route = route;

    document.querySelectorAll('.app-view').forEach((el) => el.classList.remove('active'));
    const targetView = document.getElementById(`view-${route}`);
    if (targetView) targetView.classList.add('active');

    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.route === route);
    });

    if (route === 'home') {
      renderHomeView();
    } else if (route === 'study') {
      if (opts.chapterId) UIState.studyChapterId = opts.chapterId;
      ProgressSync.getStore().lastChapterId = UIState.studyChapterId;
      ProgressSync.saveLocal();
      renderStudyView(opts.sectionId || null);
    } else if (route === 'practice') {
      renderPracticeView();
    } else if (route === 'mistakes') {
      renderMistakesView();
    } else if (route === 'reference') {
      renderReferenceView();
    }

    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function updateGlobalMistakeBadge() {
    const stats = computeOverallStats();
    const badge = document.getElementById('nav-mistake-badge');
    if (badge) badge.textContent = stats.wrongCount;
    const heroUncorrected = document.getElementById('hero-uncorrected-count');
    if (heroUncorrected) heroUncorrected.textContent = stats.wrongCount;
  }

  // =========================================================================
  // 视图 1：首页学习总览
  // =========================================================================
  function renderHomeView() {
    const stats = computeOverallStats();
    updateGlobalMistakeBadge();

    document.getElementById('home-overall-pct').textContent = `${stats.overallPct}%`;
    document.getElementById('home-overall-bar').style.width = `${stats.overallPct}%`;
    document.getElementById('home-overall-sub').textContent =
      `知识点 ${stats.doneSections}/${stats.totalSections} 节 · 真题 ${stats.answeredCount}/${stats.totalQuestions} 题`;

    document.getElementById('stat-chapters-done').textContent = stats.doneChapters;
    document.getElementById('stat-chapters-total').textContent = stats.totalChapters;
    document.getElementById('stat-sections-detail').textContent =
      `知识小节已完成 ${stats.doneSections} / ${stats.totalSections} 节`;

    document.getElementById('stat-q-done').textContent = stats.answeredCount;
    document.getElementById('stat-q-total').textContent = stats.totalQuestions;
    document.getElementById('stat-q-remaining').textContent = `剩余未作答 ${stats.unansweredCount} 题`;

    document.getElementById('stat-accuracy').textContent = `${stats.accuracy}%`;
    document.getElementById('stat-accuracy-detail').textContent =
      `答对 ${stats.correctCount} 题 · 答错 ${stats.wrongCount} 题（仅统计已提交）`;

    document.getElementById('stat-ever-wrong').textContent = stats.everWrongCount;
    document.getElementById('stat-still-wrong').textContent = stats.wrongCount;

    // 渲染各章节卡片
    const grid = document.getElementById('home-chapters-grid');
    grid.innerHTML = '';

    DATA.chapters.forEach((ch) => {
      const secTotal = ch.sections.length;
      const secDone = ch.sections.filter((s) => ProgressSync.isSectionCompleted(s.id)).length;
      const qStats = computeListStats(ch.questionIds);

      const isComplete =
        secDone === secTotal && (qStats.total === 0 || qStats.done === qStats.total);
      const isStarted = secDone > 0 || qStats.done > 0;

      const combinedPct = Math.round(
        (((secTotal > 0 ? secDone / secTotal : 1) +
          (qStats.total > 0 ? qStats.done / qStats.total : 1)) /
          2) *
          100
      );

      const card = document.createElement('div');
      card.className = `chapter-card card ${isComplete ? 'is-complete' : ''}`;

      const statusBadge = isComplete
        ? '<span class="ch-status-tag done">✅ 已完成</span>'
        : isStarted
        ? '<span class="ch-status-tag in-progress">⏳ 学习中</span>'
        : '<span class="ch-status-tag todo">○ 未开始</span>';

      card.innerHTML = `
        <div class="ch-card-top">
          <h3 class="ch-card-title">${ch.shortTitle}</h3>
          ${statusBadge}
        </div>
        <div class="ch-card-metrics">
          <span>知识点：<strong>${secDone}/${secTotal}</strong> 节</span>
          <span>真题：<strong>${qStats.done}/${qStats.total}</strong> 题</span>
          ${
            qStats.total > 0
              ? `<span>对 <strong style="color:var(--green)">${qStats.correct}</strong> · 错 <strong style="color:var(--red)">${qStats.wrong}</strong> · 正确率 <strong>${qStats.accuracy}%</strong></span>`
              : `<span>综合串讲无独立题</span>`
          }
        </div>
        <div class="ch-card-bar"><div class="ch-card-bar-fill" style="width:${combinedPct}%"></div></div>
        <div class="ch-card-actions">
          <button class="btn btn-secondary btn-sm btn-ch-study">📖 学习知识点</button>
          ${
            qStats.total > 0
              ? `<button class="btn btn-primary btn-sm btn-ch-practice">✍️ 刷真题 (${qStats.total} 题)</button>`
              : `<button class="btn btn-outline btn-sm btn-ch-study2">🔍 进入综合剖析</button>`
          }
        </div>
      `;

      card.querySelector('.btn-ch-study')?.addEventListener('click', () => {
        navigateTo('study', { chapterId: ch.id });
      });
      card.querySelector('.btn-ch-study2')?.addEventListener('click', () => {
        navigateTo('study', { chapterId: ch.id });
      });
      card.querySelector('.btn-ch-practice')?.addEventListener('click', () => {
        startChapterPractice(ch.id);
      });

      grid.appendChild(card);
    });
  }

  // =========================================================================
  // 视图 2：知识点学习页
  // =========================================================================
  function getChapterById(chId) {
    return DATA.chapters.find((c) => c.id === chId) || DATA.chapters[0];
  }

  function renderStudyView(scrollToSectionId = null) {
    const ch = getChapterById(UIState.studyChapterId);
    UIState.studyChapterId = ch.id;

    // 1. 填充章节下拉框
    const dropdown = document.getElementById('study-chapter-dropdown');
    dropdown.innerHTML = '';
    DATA.chapters.forEach((c) => {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = c.shortTitle;
      if (c.id === ch.id) opt.selected = true;
      dropdown.appendChild(opt);
    });

    // 2. 侧边栏小节目录
    const secList = document.getElementById('study-sidebar-sections');
    secList.innerHTML = '';
    let doneSecCount = 0;

    ch.sections.forEach((sec) => {
      const isDone = ProgressSync.isSectionCompleted(sec.id);
      if (isDone) doneSecCount++;

      const item = document.createElement('div');
      item.className = 'sidebar-sec-item';
      item.innerHTML = `
        <div class="sec-item-left" title="${sec.title}">
          <span class="sec-done-icon">${isDone ? '✅' : '○'}</span>
          <span>${sec.shortTitle}</span>
        </div>
        ${sec.questionIds.length > 0 ? `<span class="sec-q-badge">${sec.questionIds.length}题</span>` : ''}
      `;
      item.addEventListener('click', () => {
        document.getElementById('study-sidebar').classList.remove('mobile-open');
        const el = document.getElementById(`sec-card-${sec.id}`);
        if (el) {
          el.classList.remove('is-collapsed');
          UIState.collapsedSections.delete(sec.id);
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
      secList.appendChild(item);
    });

    // 侧边栏底部真题入口
    const sidebarFooter = document.getElementById('study-sidebar-footer');
    if (ch.questionIds.length > 0) {
      const qStats = computeListStats(ch.questionIds);
      sidebarFooter.innerHTML = `
        <button class="btn btn-primary full" style="width:100%" id="sidebar-go-practice">
          ✍️ 本章真题 (${qStats.done}/${qStats.total})
        </button>
      `;
      document.getElementById('sidebar-go-practice').onclick = () => {
        document.getElementById('study-sidebar').classList.remove('mobile-open');
        startChapterPractice(ch.id);
      };
    } else {
      sidebarFooter.innerHTML = `<div style="font-size:12px;color:var(--text-dim);text-align:center;">本章为跨层综合剖析</div>`;
    }

    // 3. 顶部栏信息与整章完成按钮
    document.getElementById('study-breadcrumb').textContent = `计算机网络 / ${ch.shortTitle}`;
    document.getElementById('study-chapter-title').textContent = ch.title;
    document.getElementById('study-chapter-progress-pill').textContent =
      `本节进度：${doneSecCount}/${ch.sections.length} 节已完成`;

    const allSecDone = ch.sections.length > 0 && doneSecCount === ch.sections.length;
    const toggleChBtn = document.getElementById('btn-toggle-chapter-done');
    toggleChBtn.textContent = allSecDone ? '✅ 本章已全部完成 (点击取消)' : '✓ 标记本章全部已完成';
    toggleChBtn.classList.toggle('is-done', allSecDone);
    toggleChBtn.onclick = () => {
      ProgressSync.setChapterSectionsCompleted(
        ch.sections.map((s) => s.id),
        !allSecDone
      );
      showToast(allSecDone ? '已取消本章完成标记' : `🎉 已标记「${ch.shortTitle}」全部小节为已完成！`, 'success');
      renderStudyView();
      updateGlobalMistakeBadge();
    };

    const topPracBtn = document.getElementById('btn-go-chapter-practice');
    const botPracBtn = document.getElementById('btn-study-bottom-practice');
    if (ch.questionIds.length > 0) {
      topPracBtn.style.display = '';
      topPracBtn.textContent = `✍️ 开始本章真题练习 (${ch.questionIds.length} 题)`;
      topPracBtn.onclick = () => startChapterPractice(ch.id);
      botPracBtn.style.display = '';
      botPracBtn.textContent = `🚀 练习本章全部真题 (${ch.questionIds.length} 题)`;
      botPracBtn.onclick = () => startChapterPractice(ch.id);
    } else {
      topPracBtn.style.display = 'none';
      botPracBtn.style.display = 'none';
    }

    // 4. 章节导读
    const introBody = document.getElementById('study-intro-body');
    introBody.innerHTML = renderRichMarkdown(ch.introMarkdown);
    enhanceRenderedElement(introBody);

    // 5. 各知识点小节卡片
    const container = document.getElementById('study-sections-container');
    container.innerHTML = '';

    ch.sections.forEach((sec) => {
      const isDone = ProgressSync.isSectionCompleted(sec.id);
      const isCollapsed = UIState.collapsedSections.has(sec.id);
      const secCard = document.createElement('section');
      secCard.className = `section-card card ${isDone ? 'is-completed' : ''} ${isCollapsed ? 'is-collapsed' : ''}`;
      secCard.id = `sec-card-${sec.id}`;

      const header = document.createElement('div');
      header.className = 'section-card-header';
      header.innerHTML = `
        <div class="sec-header-left" title="点击折叠/展开本节内容">
          <span class="sec-collapse-arrow">▼</span>
          <h2 class="sec-title-text">${sec.title}</h2>
        </div>
        <div class="sec-header-actions">
          <button class="btn btn-outline btn-sm btn-toggle-sec ${isDone ? 'is-done' : ''}">
            ${isDone ? '✅ 本节已完成' : '○ 标记本节已完成'}
          </button>
        </div>
      `;

      header.querySelector('.sec-header-left').addEventListener('click', () => {
        if (UIState.collapsedSections.has(sec.id)) {
          UIState.collapsedSections.delete(sec.id);
          secCard.classList.remove('is-collapsed');
        } else {
          UIState.collapsedSections.add(sec.id);
          secCard.classList.add('is-collapsed');
        }
      });

      header.querySelector('.btn-toggle-sec').addEventListener('click', (e) => {
        e.stopPropagation();
        const next = !ProgressSync.isSectionCompleted(sec.id);
        ProgressSync.setSectionCompleted(sec.id, next);
        showToast(next ? `✅ 已完成 ${sec.shortTitle}` : `已设为未完成：${sec.shortTitle}`, next ? 'success' : 'info');
        renderStudyView();
      });

      const body = document.createElement('div');
      body.className = 'section-card-body markdown-body';
      body.innerHTML = renderRichMarkdown(sec.markdown);
      makeSubHeadingsCollapsible(body);
      enhanceRenderedElement(body);

      secCard.appendChild(header);
      secCard.appendChild(body);

      // 小节底部对应真题入口
      const footer = document.createElement('div');
      footer.className = 'section-card-footer';
      if (sec.questionIds.length > 0) {
        const sStats = computeListStats(sec.questionIds);
        footer.innerHTML = `
          <div class="sec-q-summary">
            🎯 本节对应历年真题：共 <strong>${sStats.total}</strong> 题 ·
            已做 <strong>${sStats.done}</strong> ·
            答对 <strong style="color:var(--green)">${sStats.correct}</strong> ·
            答错 <strong style="color:var(--red)">${sStats.wrong}</strong>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${!isDone ? `<button class="btn btn-outline btn-sm btn-done-and-prac">✅ 完成本节并刷对应真题</button>` : ''}
            <button class="btn btn-primary btn-sm btn-sec-prac">✍️ 练习本节真题 (${sStats.total} 题) →</button>
          </div>
        `;
        footer.querySelector('.btn-sec-prac').addEventListener('click', () => {
          startSectionPractice(ch.id, sec);
        });
        footer.querySelector('.btn-done-and-prac')?.addEventListener('click', () => {
          ProgressSync.setSectionCompleted(sec.id, true);
          startSectionPractice(ch.id, sec);
        });
      } else {
        footer.innerHTML = `
          <div class="sec-q-summary">📖 本节为理论导引与概念铺垫（无独立归属真题）</div>
          ${!isDone ? `<button class="btn btn-outline btn-sm btn-mark-done-only">✓ 标记本节已学完</button>` : `<span style="font-size:13px;color:var(--green);">✅ 已学完</span>`}
        `;
        footer.querySelector('.btn-mark-done-only')?.addEventListener('click', () => {
          ProgressSync.setSectionCompleted(sec.id, true);
          showToast(`✅ 已完成 ${sec.shortTitle}`, 'success');
          renderStudyView();
        });
      }
      secCard.appendChild(footer);
      container.appendChild(secCard);
    });

    // 6. 跨章说明卡片
    const footerNote = document.getElementById('study-footer-note');
    if (ch.footerNoteMarkdown) {
      footerNote.style.display = '';
      footerNote.innerHTML = renderRichMarkdown(ch.footerNoteMarkdown);
      enhanceRenderedElement(footerNote);
    } else {
      footerNote.style.display = 'none';
    }

    // 7. 上一章 / 下一章按钮
    const chIdx = DATA.chapters.findIndex((c) => c.id === ch.id);
    const prevBtn = document.getElementById('btn-study-prev-ch');
    const nextBtn = document.getElementById('btn-study-next-ch');
    prevBtn.disabled = chIdx <= 0;
    nextBtn.disabled = chIdx >= DATA.chapters.length - 1;
    prevBtn.onclick = () => {
      if (chIdx > 0) navigateTo('study', { chapterId: DATA.chapters[chIdx - 1].id });
    };
    nextBtn.onclick = () => {
      if (chIdx < DATA.chapters.length - 1) navigateTo('study', { chapterId: DATA.chapters[chIdx + 1].id });
    };

    if (scrollToSectionId) {
      setTimeout(() => {
        const el = document.getElementById(`sec-card-${scrollToSectionId}`);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  }

  // =========================================================================
  // 视图 3：一页一题真题练习页 + 键盘答题状态机 + 实时答题卡
  // =========================================================================
  function startChapterPractice(chapterId, targetQuestionId = null) {
    const ch = getChapterById(chapterId);
    if (!ch.questionIds.length) {
      showToast('该章节为综合分析，暂无独立真题', 'warn');
      return;
    }
    const startIndex = targetQuestionId ? Math.max(0, ch.questionIds.indexOf(targetQuestionId)) : 0;
    UIState.practice = {
      mode: 'chapter',
      label: `${ch.shortTitle} · 全部真题`,
      chapterId: ch.id,
      sectionId: null,
      questionIds: [...ch.questionIds],
      index: startIndex,
      selectedOption: null,
      submittedInView: false,
    };
    syncCurrentQuestionSessionState();
    navigateTo('practice');
  }

  function startSectionPractice(chapterId, sec) {
    if (!sec.questionIds.length) return;
    const ch = getChapterById(chapterId);
    UIState.practice = {
      mode: 'section',
      label: `${ch.shortTitle} · ${sec.shortTitle}`,
      chapterId: ch.id,
      sectionId: sec.id,
      questionIds: [...sec.questionIds],
      index: 0,
      selectedOption: null,
      submittedInView: false,
    };
    syncCurrentQuestionSessionState();
    navigateTo('practice');
  }

  function startMistakePractice(onlyUncorrected = true, chapterFilter = 'all') {
    const qids = getFilteredMistakeIds(onlyUncorrected ? 'uncorrected' : 'all', chapterFilter, '');
    if (qids.length === 0) {
      showToast(onlyUncorrected ? '太棒了，当前没有待订正的错题！' : '暂无历史错题记录', 'success');
      return;
    }
    UIState.practice = {
      mode: onlyUncorrected ? 'mistakes_uncorrected' : 'mistakes_all',
      label: onlyUncorrected ? '🔥 未订正错题专项练习' : '🔁 全部历史错题重刷',
      chapterId: DATA.questionsMap[qids[0]].chapterId,
      sectionId: null,
      questionIds: qids,
      index: 0,
      selectedOption: null,
      submittedInView: false,
    };
    syncCurrentQuestionSessionState();
    navigateTo('practice');
  }

  function getCurrentPracticeQid() {
    const p = UIState.practice;
    if (!p.questionIds.length) {
      // 默认进入第 01 章
      const ch = DATA.chapters[0];
      p.mode = 'chapter';
      p.label = `${ch.shortTitle} · 全部真题`;
      p.chapterId = ch.id;
      p.questionIds = [...ch.questionIds];
      p.index = 0;
    }
    return p.questionIds[p.index] || p.questionIds[0];
  }

  function syncCurrentQuestionSessionState() {
    const qid = getCurrentPracticeQid();
    const q = DATA.questionsMap[qid];
    const rec = ProgressSync.getQuestionRecord(qid, q.answer);
    if (rec.answered) {
      UIState.practice.selectedOption = rec.lastAnswer;
      UIState.practice.submittedInView = true;
    } else {
      UIState.practice.selectedOption = null;
      UIState.practice.submittedInView = false;
    }
  }

  function renderPracticeView() {
    const p = UIState.practice;
    const qid = getCurrentPracticeQid();
    const q = DATA.questionsMap[qid];
    const rec = ProgressSync.getQuestionRecord(qid, q.answer);

    // 顶部栏
    document.getElementById('prac-mode-badge').textContent = p.label;
    document.getElementById('prac-q-meta').textContent = `${q.title} · 唯一编号: ${q.id}`;
    document.getElementById('prac-index-text').textContent = `第 ${p.index + 1} / ${p.questionIds.length} 题`;

    document.getElementById('btn-back-to-study').onclick = () => {
      navigateTo('study', { chapterId: q.chapterId, sectionId: q.sectionIds[0] || null });
    };

    // 题头徽章
    const badgesEl = document.getElementById('prac-q-badges');
    let badgesHtml = `
      <span class="q-badge badge-year">📅 ${q.title}</span>
      <span class="q-badge">🏷️ ${q.tag}</span>
      <span class="q-badge">📑 ${q.practiceGroupTitle.replace(' 历年真题实战', '')}</span>
    `;
    if (rec.answered) {
      badgesHtml +=
        rec.status === 'correct'
          ? `<span class="q-badge badge-correct">✅ 本题已答对</span>`
          : `<span class="q-badge badge-wrong">❌ 上次答错（选 ${rec.lastAnswer}）</span>`;
    }
    if (rec.everWrong) {
      badgesHtml += `<span class="q-badge badge-ever-wrong">⚠️ 曾经答错</span>`;
    }
    badgesEl.innerHTML = badgesHtml;

    const attemptMeta = document.getElementById('prac-attempt-meta');
    if (rec.attemptCount > 0) {
      const timeStr = rec.lastAnsweredAt ? new Date(rec.lastAnsweredAt).toLocaleString() : '';
      attemptMeta.textContent = `作答 ${rec.attemptCount} 次 · 最近: ${timeStr}`;
    } else {
      attemptMeta.textContent = '尚未作答';
    }

    // 收藏按钮（利用笔记星标或本地简单标记，也可顺带提示）
    const starBtn = document.getElementById('btn-prac-star');
    const currentNote = ProgressSync.getNote(qid);
    const isStarred = currentNote.startsWith('[★重点]');
    starBtn.classList.toggle('starred', isStarred);
    starBtn.textContent = isStarred ? '★ 已标重点' : '☆ 标为重点';
    starBtn.onclick = () => {
      const n = ProgressSync.getNote(qid);
      const next = n.startsWith('[★重点]') ? n.replace(/^\[★重点\]\s*/, '') : `[★重点] ${n}`.trim();
      ProgressSync.saveNote(qid, next);
      renderPracticeView();
    };

    // 题干
    const stemEl = document.getElementById('prac-q-stem');
    stemEl.innerHTML = renderRichMarkdown(q.stemMarkdown);
    enhanceRenderedElement(stemEl);

    // A/B/C/D 选项渲染
    const optsContainer = document.getElementById('prac-q-options');
    optsContainer.innerHTML = '';
    q.options.forEach((opt) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'option-btn';
      btn.dataset.key = opt.key;

      if (p.submittedInView) {
        btn.disabled = true;
        if (opt.key === q.answer) {
          btn.classList.add('is-correct');
        } else if (opt.key === p.selectedOption && p.selectedOption !== q.answer) {
          btn.classList.add('is-wrong');
        }
      } else if (p.selectedOption === opt.key) {
        btn.classList.add('is-selected');
      }

      btn.innerHTML = `
        <span class="option-key">${opt.key}</span>
        <div class="option-text markdown-body">${renderRichMarkdown(opt.textMarkdown)}</div>
      `;

      btn.addEventListener('click', () => {
        if (UIState.practice.submittedInView) return;
        selectPracticeOption(opt.key);
      });

      optsContainer.appendChild(btn);
    });
    enhanceRenderedElement(optsContainer);

    // 按钮区状态控制
    const prevBtn = document.getElementById('btn-prac-prev');
    const redoBtn = document.getElementById('btn-prac-redo');
    const submitBtn = document.getElementById('btn-prac-submit');
    const nextEnterBtn = document.getElementById('btn-prac-next-enter');
    const nextBtn = document.getElementById('btn-prac-next');

    prevBtn.disabled = p.index <= 0;
    prevBtn.onclick = () => goPrevQuestion();

    if (p.submittedInView) {
      submitBtn.style.display = 'none';
      redoBtn.style.display = '';
      nextEnterBtn.style.display = '';
      nextBtn.style.display = 'none';
      nextEnterBtn.textContent = p.index >= p.questionIds.length - 1 ? '🏁 完成本组（返回知识点）' : '下一题 (Enter) ➡️';
      nextEnterBtn.onclick = () => goNextQuestion();
      redoBtn.onclick = () => {
        UIState.practice.submittedInView = false;
        UIState.practice.selectedOption = null;
        renderPracticeView();
      };
    } else {
      submitBtn.style.display = '';
      submitBtn.disabled = !p.selectedOption;
      submitBtn.onclick = () => submitCurrentAnswer();
      redoBtn.style.display = 'none';
      nextEnterBtn.style.display = 'none';
      nextBtn.style.display = '';
      nextBtn.disabled = p.index >= p.questionIds.length - 1;
      nextBtn.onclick = () => goNextQuestion();
    }

    // 反馈横幅与详细解析
    const feedbackEl = document.getElementById('prac-q-feedback');
    const expEl = document.getElementById('prac-q-explanation');
    const expBody = document.getElementById('prac-q-explanation-body');

    if (p.submittedInView) {
      const isRight = p.selectedOption === q.answer;
      feedbackEl.style.display = '';
      feedbackEl.className = `q-feedback ${isRight ? 'correct' : 'wrong'}`;
      feedbackEl.innerHTML = isRight
        ? `✅ <strong>回答正确！</strong> 你选择了 <code>${p.selectedOption}</code>。再按一次 <kbd>Enter</kbd> 自动进入下一题。`
        : `❌ <strong>回答错误！</strong> 你选择了 <code>${p.selectedOption}</code>，正确答案是 <strong style="color:var(--green)">${q.answer}</strong>。本题已自动收录进错题本！`;

      expEl.style.display = '';
      expBody.innerHTML = renderRichMarkdown(q.explanationMarkdown);
      enhanceRenderedElement(expBody);
    } else {
      feedbackEl.style.display = 'none';
      expEl.style.display = 'none';
    }

    // 个人笔记框（切换题目时不重复触发保存）
    const noteEl = document.getElementById('prac-q-note');
    noteEl.value = currentNote;
    noteEl.oninput = () => {
      ProgressSync.saveNote(qid, noteEl.value);
    };

    // 更新答题卡
    renderAnswerSheet();
    updateGlobalMistakeBadge();
  }

  function selectPracticeOption(letter) {
    if (UIState.practice.submittedInView) return;
    UIState.practice.selectedOption = letter;

    // 即时轻量更新选中高亮与提交按钮，避免整页重绘导致闪烁
    document.querySelectorAll('#prac-q-options .option-btn').forEach((btn) => {
      btn.classList.toggle('is-selected', btn.dataset.key === letter);
    });
    const submitBtn = document.getElementById('btn-prac-submit');
    if (submitBtn) submitBtn.disabled = false;
  }

  function resetPracticeFocus() {
    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
    const card = document.getElementById('practice-question-card');
    if (card && typeof card.focus === 'function') {
      card.focus({ preventScroll: true });
    }
  }

  function submitCurrentAnswer() {
    const p = UIState.practice;
    if (p.submittedInView) return;
    if (!p.selectedOption) {
      showToast('请先按 A / B / C / D 选择一个选项，再按 Enter 提交！', 'warn');
      return;
    }

    const qid = getCurrentPracticeQid();
    const q = DATA.questionsMap[qid];
    ProgressSync.recordQuestionAttempt(qid, p.selectedOption, q.answer);
    p.submittedInView = true;

    renderPracticeView();
    resetPracticeFocus();
  }

  function jumpToPracticeIndex(newIndex) {
    const p = UIState.practice;
    if (newIndex < 0 || newIndex >= p.questionIds.length) return;
    p.index = newIndex;
    syncCurrentQuestionSessionState();
    renderPracticeView();
    resetPracticeFocus();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function goPrevQuestion() {
    if (UIState.practice.index > 0) {
      jumpToPracticeIndex(UIState.practice.index - 1);
    }
  }

  function goNextQuestion() {
    const p = UIState.practice;
    if (p.index < p.questionIds.length - 1) {
      jumpToPracticeIndex(p.index + 1);
    } else {
      showToast('🎉 本组真题已全部浏览完毕！', 'success');
      if (p.mode === 'chapter' || p.mode === 'section') {
        navigateTo('study', { chapterId: p.chapterId });
      } else {
        navigateTo('mistakes');
      }
    }
  }

  function renderAnswerSheet() {
    const p = UIState.practice;
    const stats = computeListStats(p.questionIds);

    document.getElementById('sheet-stat-total').textContent = stats.total;
    document.getElementById('sheet-stat-done').textContent = stats.done;
    document.getElementById('sheet-stat-correct').textContent = stats.correct;
    document.getElementById('sheet-stat-wrong').textContent = stats.wrong;
    document.getElementById('sheet-stat-unanswered').textContent = stats.unanswered;
    document.getElementById('sheet-stat-accuracy').textContent = `${stats.accuracy}%`;

    const grid = document.getElementById('sheet-grid');
    grid.innerHTML = '';

    p.questionIds.forEach((qid, idx) => {
      const q = DATA.questionsMap[qid];
      const rec = ProgressSync.getQuestionRecord(qid, q.answer);
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'sheet-chip';
      if (rec.answered) {
        chip.classList.add(rec.status === 'correct' ? 'status-correct' : 'status-wrong');
      }
      if (idx === p.index) {
        chip.classList.add('is-current');
      }
      chip.title = `${q.title} (${qid})${rec.everWrong ? ' · 曾经答错' : ''}`;
      chip.innerHTML = `${idx + 1}${rec.everWrong ? '<span class="chip-ever-wrong-dot"></span>' : ''}`;

      chip.addEventListener('click', () => {
        document.getElementById('practice-answer-sheet').classList.remove('mobile-open');
        jumpToPracticeIndex(idx);
      });

      grid.appendChild(chip);
    });
  }

  // =========================================================================
  // 视图 4：错题管理中心
  // =========================================================================
  function getFilteredMistakeIds(filterType, chapterFilter, searchQuery) {
    const query = (searchQuery || '').trim().toLowerCase();
    return DATA.questionOrder.filter((qid) => {
      const q = DATA.questionsMap[qid];
      const rec = ProgressSync.getQuestionRecord(qid, q.answer);
      if (!rec.everWrong) return false;

      if (filterType === 'uncorrected' && rec.status !== 'wrong') return false;
      if (filterType === 'corrected' && rec.status !== 'correct') return false;
      if (chapterFilter && chapterFilter !== 'all' && q.chapterId !== chapterFilter) return false;

      if (query) {
        const hay = `${q.id} ${q.title} ${q.tag} ${q.stemMarkdown}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });
  }

  function renderMistakesView() {
    updateGlobalMistakeBadge();

    // 填充章节筛选下拉框
    const chSelect = document.getElementById('mistakes-chapter-select');
    if (chSelect.options.length <= 1) {
      DATA.chapters.forEach((ch) => {
        if (ch.questionIds.length === 0) return;
        const opt = document.createElement('option');
        opt.value = ch.id;
        opt.textContent = ch.shortTitle;
        chSelect.appendChild(opt);
      });
    }
    chSelect.value = UIState.mistakesChapter;

    const allMistakes = getFilteredMistakeIds('all', 'all', '');
    const uncorrected = getFilteredMistakeIds('uncorrected', 'all', '');
    document.getElementById('mistakes-all-num').textContent = allMistakes.length;
    document.getElementById('mistakes-uncorrected-num').textContent = uncorrected.length;

    const filtered = getFilteredMistakeIds(
      UIState.mistakesFilter,
      UIState.mistakesChapter,
      UIState.mistakesSearch
    );

    const listEl = document.getElementById('mistakes-list-container');
    listEl.innerHTML = '';

    if (filtered.length === 0) {
      listEl.innerHTML = `
        <div class="empty-state card">
          <div style="font-size:32px;margin-bottom:8px;">🎉</div>
          <div>${allMistakes.length === 0 ? '目前还没有错题记录，快去刷题检验学习成果吧！' : '当前筛选条件下没有符合的错题。'}</div>
        </div>
      `;
      return;
    }

    filtered.forEach((qid) => {
      const q = DATA.questionsMap[qid];
      const rec = ProgressSync.getQuestionRecord(qid, q.answer);
      const isCorrected = rec.status === 'correct';

      const card = document.createElement('div');
      card.className = 'mistake-card card';

      const timeStr = rec.lastAnsweredAt ? new Date(rec.lastAnsweredAt).toLocaleString() : '未知';

      card.innerHTML = `
        <div class="mistake-card-top">
          <div class="q-badges">
            <span class="q-badge badge-year">${q.title} (${q.id})</span>
            <span class="q-badge">${q.chapterTitle}</span>
            <span class="q-badge ${isCorrected ? 'badge-correct' : 'badge-wrong'}">
              ${isCorrected ? '✅ 已订正 (曾错)' : '❌ 待订正'}
            </span>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-outline btn-sm btn-jump-origin">🔗 回到原章节练习</button>
          </div>
        </div>
        <div class="markdown-body mistake-stem">${renderRichMarkdown(q.stemMarkdown)}</div>
        <div class="mistake-ans-bar">
          <span>你的最近答案：<strong style="color:${isCorrected ? 'var(--green)' : 'var(--red)'}">${rec.lastAnswer || '-'}</strong></span>
          <span>正确答案：<strong style="color:var(--green)">${q.answer}</strong></span>
          <span>累计作答：<strong>${rec.attemptCount}</strong> 次</span>
          <span>最近作答时间：<strong>${timeStr}</strong></span>
        </div>
        <details class="mistake-details">
          <summary>💡 展开查看全部选项与详细解析</summary>
          <div class="markdown-body" style="margin-top:10px;">
            ${q.options.map((o) => `<p><strong>${o.key}.</strong> ${o.textMarkdown}</p>`).join('')}
            <hr class="divider" />
            ${renderRichMarkdown(q.explanationMarkdown)}
          </div>
        </details>
      `;

      card.querySelector('.btn-jump-origin').addEventListener('click', () => {
        startChapterPractice(q.chapterId, q.id);
      });

      listEl.appendChild(card);
      enhanceRenderedElement(card);
    });
  }

  // =========================================================================
  // 视图 5：速查手册（第 11~14 部分）
  // =========================================================================
  function renderReferenceView() {
    const navList = document.getElementById('ref-nav-list');
    navList.innerHTML = '';

    DATA.references.forEach((ref) => {
      const btn = document.createElement('button');
      btn.className = `ref-nav-item ${ref.id === UIState.refId ? 'active' : ''}`;
      btn.textContent = ref.shortTitle;
      btn.onclick = () => {
        UIState.refId = ref.id;
        UIState.refSearch = '';
        document.getElementById('ref-search-input').value = '';
        renderReferenceView();
      };
      navList.appendChild(btn);
    });

    const cur = DATA.references.find((r) => r.id === UIState.refId) || DATA.references[0];
    document.getElementById('ref-title').textContent = cur.title;

    let mdText = cur.markdown;
    const kw = UIState.refSearch.trim().toLowerCase();
    if (kw) {
      const lines = mdText.splitlines ? mdText.splitlines() : mdText.split('\n');
      const filteredLines = lines.filter((l) => {
        if (l.startsWith('#') || l.startsWith('| ---') || l.startsWith('| :---:') || l.startsWith('| 序号') || l.startsWith('| 英文缩写') || l.startsWith('| 对比维度')) {
          return true;
        }
        return l.toLowerCase().includes(kw);
      });
      mdText = filteredLines.join('\n');
    }

    const body = document.getElementById('ref-markdown-body');
    body.innerHTML = renderRichMarkdown(mdText);
    enhanceRenderedElement(body);
  }

  // =========================================================================
  // 模态框：双模云同步中心（GitHub Gist + Cloudflare D1）
  // =========================================================================
  function openSyncModal() {
    const modal = document.getElementById('modal-sync');
    modal.classList.add('active');
    modal.setAttribute('aria-hidden', 'false');

    const store = ProgressSync.getStore();
    document.getElementById('gist-token-input').value = store.gist.token || '';
    document.getElementById('gist-id-input').value = store.gist.gistId || '';
    document.getElementById('gist-auto-sync').checked = !!store.gist.autoSync;

    refreshSyncModalStatus();
    refreshD1Panel();
  }

  function closeSyncModal() {
    const modal = document.getElementById('modal-sync');
    modal.classList.remove('active');
    modal.setAttribute('aria-hidden', 'true');
  }

  function refreshSyncModalStatus() {
    const store = ProgressSync.getStore();
    const banner = document.getElementById('sync-status-banner');
    const parts = [];
    if (store.d1.username) {
      parts.push(`⚡ Cloudflare D1 账号：<strong>${store.d1.username}</strong>（上次同步：${store.d1.lastSyncAt || '尚未同步'}）`);
    }
    if (store.gist.token && store.gist.gistId) {
      parts.push(`🐙 GitHub Gist：<code>${store.gist.gistId}</code>（上次同步：${store.gist.lastSyncAt || '尚未同步'}）`);
    }
    if (parts.length === 0) {
      parts.push('🟡 当前尚未配置云端存档，学习进度暂存本地 <code>localStorage</code>。推荐绑定 GitHub Gist 或登录 Cloudflare D1 账号。');
    }
    if (store.pendingSync && (store.d1.username || (store.gist.token && store.gist.gistId))) {
      parts.push('<span style="color:var(--amber)">⏳ 有本地修改等待同步</span>');
    }
    banner.innerHTML = parts.join('<br>');
  }

  async function refreshD1Panel() {
    const notice = document.getElementById('d1-availability-notice');
    const authForm = document.getElementById('d1-auth-form');
    const loggedBox = document.getElementById('d1-logged-in-box');
    const store = ProgressSync.getStore();

    notice.textContent = '⏳ 正在检测 Cloudflare D1 后端状态...';
    const check = await ProgressSync.checkD1Availability();

    if (check.available) {
      notice.innerHTML = `<span style="color:var(--green)">🟢 后端已连接：${check.reason}</span>`;
    } else {
      notice.innerHTML = `<span style="color:var(--amber)">🟡 提示：${check.reason}。若暂未部署 D1，请直接使用左侧「GitHub Gist (GIS) 云存档」或本地 JSON 备份！</span>`;
    }

    if (store.d1.username) {
      authForm.style.display = 'none';
      loggedBox.style.display = '';
      document.getElementById('d1-current-user').textContent = store.d1.username;
      document.getElementById('d1-last-sync-text').textContent =
        `上次同步：${store.d1.lastSyncAt || '刚刚'}`;
    } else {
      authForm.style.display = '';
      loggedBox.style.display = 'none';
    }
  }

  // =========================================================================
  // 键盘快捷键引擎（严格按照需求规范）
  // =========================================================================
  function initKeyboardShortcuts() {
    window.addEventListener('keydown', (e) => {
      // 1. 组合键不拦截
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      // 2. 正在输入文本框/搜索框/下拉框时不触发答题快捷键
      const tag = (e.target && e.target.tagName) || '';
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || (e.target && e.target.isContentEditable)) {
        return;
      }

      // 3. ESC 关闭弹窗或移动端抽屉
      if (e.key === 'Escape') {
        closeSyncModal();
        document.getElementById('study-sidebar').classList.remove('mobile-open');
        document.getElementById('practice-answer-sheet').classList.remove('mobile-open');
        return;
      }

      // 4. 若同步弹窗处于打开状态，不触发答题操作
      if (document.getElementById('modal-sync').classList.contains('active')) return;

      // 5. 仅在真题练习页启用答题快捷键
      if (UIState.route !== 'practice') return;

      const keyUpper = e.key.toUpperCase();
      const mapNum = { '1': 'A', '2': 'B', '3': 'C', '4': 'D' };
      const letter = ['A', 'B', 'C', 'D'].includes(keyUpper) ? keyUpper : mapNum[e.key];

      if (letter) {
        if (!UIState.practice.submittedInView) {
          e.preventDefault();
          selectPracticeOption(letter);
        }
        return;
      }

      if (e.key === 'Enter') {
        e.preventDefault();
        if (!UIState.practice.submittedInView) {
          // 未选中选项时不跳过，内部会弹出提醒
          submitCurrentAnswer();
        } else {
          // 已提交后再次按 Enter 自动进入下一题
          goNextQuestion();
        }
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrevQuestion();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNextQuestion();
      }
    });
  }

  // =========================================================================
  // 事件绑定与初始化
  // =========================================================================
  function bindEvents() {
    // 顶部导航
    document.getElementById('btn-brand-home').onclick = () => navigateTo('home');
    document.querySelectorAll('.nav-tab').forEach((tab) => {
      tab.addEventListener('click', () => navigateTo(tab.dataset.route));
    });

    document.getElementById('btn-toggle-theme').onclick = () => {
      const cur = ProgressSync.getStore().theme;
      applyTheme(cur === 'dark' ? 'light' : 'dark');
      if (UIState.route === 'study') renderStudyView();
      else if (UIState.route === 'reference') renderReferenceView();
    };

    // 首页按钮
    document.getElementById('btn-resume-study').onclick = () => {
      const chId = ProgressSync.getStore().lastChapterId || 'ch01';
      navigateTo('study', { chapterId: chId });
    };
    document.getElementById('btn-home-mistakes').onclick = () => navigateTo('mistakes');
    document.getElementById('btn-home-sync').onclick = openSyncModal;
    document.getElementById('btn-open-sync').onclick = openSyncModal;

    // 知识点页面侧边栏切换与抽屉
    document.getElementById('study-chapter-dropdown').onchange = (e) => {
      navigateTo('study', { chapterId: e.target.value });
    };
    document.getElementById('btn-mobile-sidebar').onclick = () => {
      if (UIState.route !== 'study') navigateTo('study');
      document.getElementById('study-sidebar').classList.toggle('mobile-open');
    };
    document.getElementById('btn-close-study-sidebar').onclick = () => {
      document.getElementById('study-sidebar').classList.remove('mobile-open');
    };

    // 刷题页移动端答题卡抽屉
    document.getElementById('btn-toggle-mobile-sheet').onclick = () => {
      document.getElementById('practice-answer-sheet').classList.toggle('mobile-open');
    };
    document.getElementById('btn-close-mobile-sheet').onclick = () => {
      document.getElementById('practice-answer-sheet').classList.remove('mobile-open');
    };

    // 错题本筛选与专项刷题
    document.querySelectorAll('[data-mfilter]').forEach((btn) => {
      btn.onclick = () => {
        document.querySelectorAll('[data-mfilter]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        UIState.mistakesFilter = btn.dataset.mfilter;
        renderMistakesView();
      };
    });
    document.getElementById('mistakes-chapter-select').onchange = (e) => {
      UIState.mistakesChapter = e.target.value;
      renderMistakesView();
    };
    document.getElementById('mistakes-search-input').oninput = (e) => {
      UIState.mistakesSearch = e.target.value;
      renderMistakesView();
    };
    document.getElementById('btn-practice-uncorrected').onclick = () => {
      startMistakePractice(true, UIState.mistakesChapter);
    };
    document.getElementById('btn-practice-all-mistakes').onclick = () => {
      startMistakePractice(false, UIState.mistakesChapter);
    };

    // 速查手册搜索
    document.getElementById('ref-search-input').oninput = (e) => {
      UIState.refSearch = e.target.value;
      renderReferenceView();
    };

    // 同步模态框
    document.getElementById('btn-close-sync').onclick = closeSyncModal;
    document.getElementById('modal-sync').onclick = (e) => {
      if (e.target.id === 'modal-sync') closeSyncModal();
    };
    document.querySelectorAll('.sync-tab').forEach((tab) => {
      tab.onclick = () => {
        document.querySelectorAll('.sync-tab').forEach((t) => t.classList.remove('active'));
        document.querySelectorAll('.sync-panel').forEach((p) => p.classList.remove('active'));
        tab.classList.add('active');
        document.getElementById(`panel-sync-${tab.dataset.synctab}`).classList.add('active');
      };
    });

    // GitHub Gist 按钮
    const saveGistInputs = () => {
      const store = ProgressSync.getStore();
      store.gist.token = document.getElementById('gist-token-input').value.trim();
      store.gist.gistId = document.getElementById('gist-id-input').value.trim();
      store.gist.autoSync = document.getElementById('gist-auto-sync').checked;
      ProgressSync.saveLocal();
    };
    document.getElementById('gist-auto-sync').onchange = saveGistInputs;

    document.getElementById('btn-gist-push').onclick = async () => {
      saveGistInputs();
      const btn = document.getElementById('btn-gist-push');
      btn.disabled = true;
      btn.textContent = '⏳ 正在上传合并...';
      try {
        const gistId = await ProgressSync.pushToGist(false);
        document.getElementById('gist-id-input').value = gistId;
        refreshSyncModalStatus();
        showToast(`🎉 已成功同步到 GitHub Gist (${gistId})`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = '☁️ 上传 / 合并到 Gist';
      }
    };

    document.getElementById('btn-gist-pull').onclick = async () => {
      saveGistInputs();
      const btn = document.getElementById('btn-gist-pull');
      btn.disabled = true;
      btn.textContent = '⏳ 正在拉取合并...';
      try {
        await ProgressSync.pullFromGist();
        refreshSyncModalStatus();
        navigateTo(UIState.route);
        showToast('🎉 已从 Gist 拉取并合并云端进度！', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = '📥 从 Gist 拉取并合并';
      }
    };

    // Cloudflare D1 账号按钮
    document.getElementById('btn-d1-login').onclick = async () => {
      const u = document.getElementById('d1-username').value.trim();
      const p = document.getElementById('d1-password').value;
      if (!u || !p) return showToast('请输入用户名和密码', 'warn');
      try {
        await ProgressSync.d1Login(u, p);
        refreshSyncModalStatus();
        refreshD1Panel();
        navigateTo(UIState.route);
        showToast(`🎉 登录成功并完成云端同步：${u}`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    };

    document.getElementById('btn-d1-register').onclick = async () => {
      const u = document.getElementById('d1-username').value.trim();
      const p = document.getElementById('d1-password').value;
      if (!u || !p) return showToast('请输入用户名和密码', 'warn');
      try {
        await ProgressSync.d1Register(u, p);
        refreshSyncModalStatus();
        refreshD1Panel();
        navigateTo(UIState.route);
        showToast(`🎉 注册并登录成功：${u}`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    };

    document.getElementById('btn-d1-logout').onclick = async () => {
      await ProgressSync.d1Logout();
      refreshSyncModalStatus();
      refreshD1Panel();
      showToast('已退出云端账号', 'info');
    };

    document.getElementById('btn-d1-sync-now').onclick = async () => {
      try {
        await ProgressSync.syncWithD1(false);
        refreshSyncModalStatus();
        refreshD1Panel();
        navigateTo(UIState.route);
        showToast('🎉 Cloudflare D1 双向合并同步完成！', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    };

    // 本地备份导入导出与重置
    document.getElementById('btn-export-json').onclick = () => {
      const payload = ProgressSync.exportSyncPayload();
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `network_handbook_progress_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('💾 学习进度 JSON 已导出', 'success');
    };

    document.getElementById('btn-import-json').onclick = () => {
      document.getElementById('input-import-json').click();
    };

    document.getElementById('input-import-json').onchange = (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const imported = JSON.parse(ev.target.result);
          ProgressSync.mergeProgressData(ProgressSync.getStore(), imported);
          ProgressSync.saveLocal();
          refreshSyncModalStatus();
          navigateTo(UIState.route);
          showToast('📂 备份已合并导入！', 'success');
        } catch (err) {
          showToast('JSON 格式解析失败，请检查文件', 'error');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    };

    document.getElementById('btn-reset-progress').onclick = () => {
      if (confirm('⚠️ 确定要清空本地所有章节进度、答题记录、历史错题与笔记吗？此操作无法撤销！')) {
        ProgressSync.resetAll();
        refreshSyncModalStatus();
        navigateTo('home');
        showToast('已清空所有本地进度记录', 'info');
      }
    };
  }

  // =========================================================================
  // 启动入口
  // =========================================================================
  document.addEventListener('DOMContentLoaded', () => {
    ProgressSync.init(() => {
      // 当后台云同步拉取更新回来后，静默刷新统计和当前视图
      updateGlobalMistakeBadge();
      if (document.getElementById('modal-sync').classList.contains('active')) {
        refreshSyncModalStatus();
      }
    });

    applyTheme(ProgressSync.getStore().theme || 'dark');
    bindEvents();
    initKeyboardShortcuts();
    navigateTo('home');
  });
})();
