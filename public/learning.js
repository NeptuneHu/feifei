(() => {
  'use strict';
  const {chapters, lessons} = window.FEIFEI_LEARNING_DATA;
  const core = window.FEIFEI_LEARNING_CORE;
  let accountId = null;
  const storageKey = () => accountId ? `${core.STORAGE_KEY}:account:${accountId}` : core.STORAGE_KEY;
  const $ = id => document.getElementById(id);
  const node = (tag, cls, value) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (value != null) el.textContent = value;
    return el;
  };
  function coinIcon() {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'learn-coin-icon'); svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#learn-coin-symbol'); svg.append(use); return svg;
  }
  function load() {
    try { return core.normalizeState(JSON.parse(localStorage.getItem(storageKey()) || 'null')); }
    catch { return core.normalizeState(null); }
  }
  let state = load();
  let previewCoins = null;
  let active = null;
  let choice = null;
  let quizDone = false;
  let lastAnswer = null;
  let initialized = false;
  let feedTimer = 0;
  let burstTimer = 0;

  function cacheState() {
    try { localStorage.setItem(storageKey(), JSON.stringify(state)); } catch {}
  }
  function persist() {
    state = core.mergeStates(load(), state);
    cacheState();
    if (accountId) window.FEIFEI_AUTH?.saveProgress(state);
    window.dispatchEvent(new CustomEvent('feifei:learning-progress', {detail: core.growth(state)}));
  }
  function renderPreview(actual = core.growth(state)) {
    const previewing = previewCoins != null && previewCoins !== actual.coins;
    const growth = previewing ? core.growth({completed: lessons.slice(0, previewCoins).map(lesson => lesson.id)}) : actual;
    const stage = $('learn-pig-stage');
    stage.style.setProperty('--learn-pig-scale', growth.scale.toFixed(3));
    stage.style.setProperty('--learn-pig-round', growth.round.toFixed(3));
    stage.dataset.stage = String(growth.stageIndex);
    stage.classList.toggle('is-preview', previewing);
    const growthImage = $('learn-growth-pig');
    const growthAsset = ['small', 'round', 'large'][growth.stageIndex] || 'small';
    if (growthImage.dataset.growthAsset !== growthAsset) {
      growthImage.src = `assets/pig/growth-${growthAsset}.png?v=growth-20261128`;
      growthImage.dataset.growthAsset = growthAsset;
    }
    growthImage.alt = previewing ? `${growth.stage.name}（体型预览）` : growth.stage.name;
    $('learn-stage-caption').textContent = previewing ? `${growth.stage.name} · 预览 ${growth.coins} 枚金币` : growth.graduated ? '15 课全部完成，肥肥毕业啦！' : growth.stage.caption;
    const range = $('learn-preview-range');
    range.max = actual.total;
    range.value = String(growth.coins);
    range.setAttribute('aria-valuetext', `${growth.coins} 枚知识金币，${growth.stage.name}${previewing ? '，仅预览' : '，当前体型'}`);
    $('learn-preview-label').textContent = previewing ? `${growth.coins} 枚 · ${growth.stage.name}` : `当前体型 · ${actual.coins} 枚`;
    $('learn-preview-reset').disabled = !previewing;
  }
  function updateStats() {
    const growth = core.growth(state);
    renderPreview(growth);
    $('learn-stage-name').textContent = growth.stage.name;
    $('learn-coins').textContent = String(growth.coins);
    $('learn-count-text').textContent = `${growth.coins} / ${growth.total}`;
    $('learn-progress').max = growth.total;
    $('learn-progress').value = growth.coins;
    $('learn-next-milestone').textContent = growth.graduated ? '全部入门知识已解锁！可以继续回顾和复习。'
      : growth.nextStage ? `再学 ${growth.remaining} 课，肥肥就会成为${growth.nextStage.name}。` : `再学 ${growth.remaining} 课，完成全部入门课程。`;
    const milestones = document.createDocumentFragment();
    core.stages.forEach((milestone, index) => {
      const reached = growth.coins >= milestone.min;
      const row = node('div', `learn-milestone${reached ? ' reached' : ''}${index === growth.stageIndex ? ' current' : ''}`);
      const dot = node('span', 'learn-milestone-dot', reached ? '✓' : milestone.min);
      row.append(dot, node('span', null, milestone.name)); milestones.append(row);
    });
    $('learn-milestones').replaceChildren(milestones);
  }
  function suggestedLesson() {
    if (state.lastLesson && !state.completed.includes(state.lastLesson)) return core.byId.get(state.lastLesson);
    return core.nextLesson(state, state.lastLesson);
  }
  function renderMap() {
    const completed = new Set(state.completed);
    const fragment = document.createDocumentFragment();
    for (const [index, chapter] of chapters.entries()) {
      const section = node('section', 'learn-chapter');
      const head = node('div', 'learn-chapter-head');
      const identity = node('div', 'learn-chapter-identity');
      const number = node('div', 'learn-chapter-number', String(index + 1).padStart(2, '0'));
      const copy = node('div', 'learn-chapter-copy');
      copy.append(node('h3', 'learn-chapter-title', chapter.title), node('p', 'learn-chapter-subtitle', chapter.subtitle));
      identity.append(number, copy);
      const done = chapter.lessons.filter(lesson => completed.has(lesson.id)).length;
      head.append(identity, node('span', 'learn-chapter-progress', `${done}/${chapter.lessons.length} 已完成`));
      const rows = node('div', 'learn-chapter-lessons');
      for (const [lessonIndex, lesson] of chapter.lessons.entries()) {
        const isDone = completed.has(lesson.id);
        const button = node('button', `learn-lesson-row${isDone ? ' done' : ''}`);
        button.type = 'button'; button.dataset.lessonId = lesson.id;
        button.setAttribute('aria-label', `${lesson.title}，${isDone ? '已完成，复习' : '未学习，开始学习'}`);
        const text = node('span', 'learn-lesson-row-copy');
        text.append(node('strong', null, lesson.title), node('small', null, `${lesson.duration} 分钟 · ${isDone ? '已完成，可复习' : '阅读 + 小练习'}`));
        const reward = node('span', 'learn-lesson-reward');
        if (!isDone) reward.append(coinIcon(), node('span', null, '+1'));
        else reward.append(node('span', null, '已喂养'));
        button.append(node('span', 'learn-lesson-dot', isDone ? '✓' : String(lessonIndex + 1)), text, reward);
        button.addEventListener('click', () => openLesson(lesson.id)); rows.append(button);
      }
      section.append(head, rows); fragment.append(section);
    }
    $('learn-chapters').replaceChildren(fragment);
    const next = suggestedLesson();
    $('learn-continue').textContent = next ? (state.completed.length || state.lastLesson ? '继续学习 →' : '开始学习 →') : '全部完成 ✓';
    $('learn-continue').disabled = !next;
  }
  function renderOptions() {
    const options = document.createDocumentFragment();
    if (!active) return;
    for (const [index, label] of active.quiz.options.entries()) {
      const selected = choice === index;
      const cls = `learn-option${selected ? ' selected' : ''}${selected && lastAnswer === 'incorrect' ? ' incorrect' : ''}${quizDone && index === active.quiz.correct ? ' correct' : ''}`;
      const button = node('button', cls); button.type = 'button';
      button.setAttribute('role', 'radio'); button.setAttribute('aria-checked', String(selected)); button.disabled = quizDone;
      button.append(node('span', 'learn-option-letter', String.fromCharCode(65 + index)), node('span', null, label));
      button.addEventListener('click', () => {
        if (quizDone) return;
        choice = index; lastAnswer = null; $('learn-feedback').hidden = true; renderOptions();
      });
      options.append(button);
    }
    $('learn-quiz-options').replaceChildren(options);
    $('learn-submit').disabled = choice == null || quizDone;
    $('learn-submit').textContent = quizDone ? '练习完成 ✓' : '确认答案';
  }
  function renderLessonState() {
    if (!active) return;
    const done = state.completed.includes(active.id);
    const label = $('learn-lesson-state');
    label.textContent = done ? '已完成 · 可复习' : '未完成'; label.classList.toggle('done', done);
    $('learn-quiz-coin-label').textContent = done ? '金币已领取' : '+1 金币';
  }
  function showMap() {
    active = null; choice = null; lastAnswer = null; quizDone = false;
    $('learn-map').hidden = false; $('learn-lesson').hidden = true;
    renderMap();
  }
  function openLesson(id) {
    init();
    const lesson = core.byId.get(id);
    if (!lesson) return false;
    state = core.mergeStates(state, load());
    active = lesson; choice = null; quizDone = false; lastAnswer = null;
    state.lastLesson = id; persist();
    $('learn-map').hidden = true; $('learn-lesson').hidden = false;
    const chapter = chapters[lesson.chapterIndex];
    $('learn-lesson-meta').textContent = `第 ${lesson.chapterIndex + 1} 章 · 第 ${lesson.lessonIndex + 1} 课 · ${chapter.title} · ${lesson.duration} 分钟`;
    $('learn-lesson-title').textContent = lesson.title;
    $('learn-lesson-intro').textContent = lesson.intro;
    $('learn-lesson-points').replaceChildren(...lesson.points.map(point => node('li', null, point)));
    $('learn-lesson-example').textContent = lesson.example;
    $('learn-lesson-takeaway').textContent = lesson.takeaway;
    const refs = lesson.refs.map(ref => { const a = node('a', null, `${ref.name} ↗`); a.href = ref.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; });
    $('learn-lesson-refs').replaceChildren(...refs);
    $('learn-quiz-prompt').textContent = lesson.quiz.prompt;
    $('learn-feedback').hidden = true; $('learn-feedback').replaceChildren();
    $('learn-result-actions').hidden = true;
    renderOptions(); renderLessonState(); updateStats();
    requestAnimationFrame(() => $('learn-lesson').scrollIntoView?.({block: 'nearest', behavior: 'auto'}));
    return true;
  }
  function feed() {
    const stage = $('learn-pig-stage'), pig = $('learn-growth-pig'), coin = $('learn-flight-coin'), burst = $('learn-feed-burst');
    clearTimeout(feedTimer); clearTimeout(burstTimer);
    stage.classList.remove('is-feeding'); coin.classList.remove('flying');
    coin.hidden = true; burst.hidden = true;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { updateStats(); return; }
    const rect = stage.getBoundingClientRect(), target = pig.getBoundingClientRect();
    if (rect.width < 10 || target.width < 10) { updateStats(); return; }
    const x = rect.width * .81, y = rect.height * .20;
    const endX = target.left + target.width * .33 - rect.left;
    const endY = target.top + target.height * .715 - rect.top;
    coin.style.left = `${x}px`; coin.style.top = `${y}px`;
    coin.style.setProperty('--flight-x', `${endX - x}px`); coin.style.setProperty('--flight-y', `${endY - y}px`);
    coin.hidden = false; burst.hidden = false;
    // Restart the coin and pig animations even if another lesson was just completed.
    void coin.getBoundingClientRect();
    coin.classList.add('flying'); stage.classList.add('is-feeding');
    feedTimer = setTimeout(() => { coin.hidden = true; coin.classList.remove('flying'); stage.classList.remove('is-feeding'); updateStats(); }, 830);
    burstTimer = setTimeout(() => { burst.hidden = true; }, 1170);
  }
  function confirm() {
    if (!active || choice == null || quizDone) return;
    const current = core.mergeStates(state, load());
    const before = core.growth(current);
    const result = core.answer(current, active.id, choice);
    if (result.status === 'invalid') return;
    state = result.state;
    lastAnswer = result.status;
    const feedback = $('learn-feedback'); feedback.hidden = false;
    feedback.classList.toggle('success', result.status !== 'incorrect'); feedback.replaceChildren();
    if (result.status === 'incorrect') {
      feedback.append(node('strong', null, '差一点，再试一次吧！'), node('p', null, active.quiz.explanation));
      renderOptions(); return;
    }
    quizDone = true;
    persist();
    const after = core.growth(state);
    if (result.awarded) {
      if (previewCoins != null) { previewCoins = null; renderPreview(before); }
      const heading = node('div', 'learn-feedback-reward'); heading.append(coinIcon(), node('span', null, '答对啦！肥肥吃掉了 1 枚知识金币。'));
      feedback.append(heading, node('p', null, active.quiz.explanation));
      if (after.stageIndex !== before.stageIndex) feedback.append(node('p', null, `新阶段解锁：${after.stage.name}！`));
      if (after.graduated) feedback.append(node('p', null, '恭喜完成全部 15 课，肥肥毕业啦！'));
      feed();
    } else {
      feedback.append(node('strong', null, '复习通过！'), node('p', null, `${active.quiz.explanation} 本课金币已领取，不重复发放。`));
      updateStats();
    }
    renderOptions(); renderLessonState(); renderMap();
    $('learn-result-actions').hidden = false;
    $('learn-next').textContent = core.nextLesson(state, active.id) ? '下一课 →' : '返回知识地图';
  }
  function init() {
    if (initialized || !$('view-learning')) return;
    initialized = true;
    $('learn-back').addEventListener('click', showMap);
    $('learn-preview-range').addEventListener('input', () => {
      const value = Math.max(0, Math.min(core.total, Math.round(Number($('learn-preview-range').value) || 0)));
      previewCoins = value === core.growth(state).coins ? null : value;
      renderPreview();
    });
    $('learn-preview-reset').addEventListener('click', () => { previewCoins = null; renderPreview(); });
    $('learn-continue').addEventListener('click', () => {
      const next = suggestedLesson();
      if (next) openLesson(next.id);
    });
    $('learn-submit').addEventListener('click', confirm);
    $('learn-next').addEventListener('click', () => { const next = core.nextLesson(state, active?.id); if (next) openLesson(next.id); else showMap(); });
    $('learn-see-growth').addEventListener('click', () => $('learn-hero').scrollIntoView?.({block:'start', behavior:'smooth'}));
    $('learn-ask').addEventListener('click', () => {
      if (active) window.dispatchEvent(new CustomEvent('feifei:ask-lesson', {detail: {question: `我正在学习「${active.title}」这一课，请用一个新手能理解的简单例子进一步解释。`}}));
    });
    window.addEventListener('storage', event => {
      if (event.key !== storageKey()) return;
      state = core.mergeStates(state, load()); updateStats(); renderMap(); renderLessonState();
    });
    updateStats(); renderMap();
  }
  function activate() { init(); state = core.mergeStates(state, load()); updateStats(); renderMap(); renderLessonState(); }
  window.addEventListener('feifei:auth-change', event => {
    const id = event.detail?.user?.id || null;
    if (id === accountId) {
      if (id) {
        const remote = core.normalizeState(event.detail.progress);
        state = core.mergeStates(remote, state);cacheState();
        if (state.completed.some(lessonId => !remote.completed.includes(lessonId))) window.FEIFEI_AUTH?.saveProgress(state);
      }
    } else {
      accountId = id;
      previewCoins = null;
      state = id ? core.mergeStates(event.detail.progress, load()) : load();
      cacheState();
      if (initialized) {
        clearTimeout(feedTimer);clearTimeout(burstTimer);
        $('learn-flight-coin').hidden=true;$('learn-feed-burst').hidden=true;
        $('learn-flight-coin').classList.remove('flying');$('learn-pig-stage').classList.remove('is-feeding');
        showMap();
      }
      if (id) window.FEIFEI_AUTH?.saveProgress(state);
    }
    if (initialized) {updateStats();renderMap();renderLessonState();}
  });
  window.addEventListener('feifei:auth-progress', event => {
    if (!accountId || event.detail?.user?.id !== accountId) return;
    state = core.mergeStates(event.detail.progress, state);cacheState();
    if (initialized) {updateStats();renderMap();renderLessonState();}
  });
  window.FEIFEI_LEARN = {activate, openLesson, getState: () => core.mergeStates(state, load()), getGrowth: () => core.growth(core.mergeStates(state, load())), findRelated: core.related};
})();
