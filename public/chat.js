(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const KEY = 'feifei-chat-session-v1';
  let accountId = null;
  let accountGeneration = 0;
  const storageKey = () => accountId ? `${KEY}:account:${accountId}` : KEY;
  const LIMIT = 600;
  const node = (tag, cls, value) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (value != null) el.textContent = value;
    return el;
  };
  const clean = (value, limit) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
  function safeNewsUrl(value) {
    try {
      const url = new URL(value);
      if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
      if (url.hostname === 'finance.eastmoney.com' && /^\/a\/\d+\.html$/.test(url.pathname)) return `https://finance.eastmoney.com${url.pathname}`;
      if (['www.stats.gov.cn', 'www.pbc.gov.cn', 'www.federalreserve.gov', 'www.szse.cn'].includes(url.hostname) && url.pathname.length > 1) return url.href;
      return '';
    } catch { return ''; }
  }
  function normalizeNews(item) {
    if (!item) return null;
    const title = clean(item.title || item.summary, 180);
    const summary = clean(item.summary || item.text, 600);
    return title || summary ? {title, summary, publishedAt: clean(item.publishedAt || item.published_at, 80), url: safeNewsUrl(item.url)} : null;
  }
  function restore() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey()) || 'null');
      const messages = Array.isArray(saved?.messages) ? saved.messages.filter(m => ['user', 'assistant'].includes(m?.role) && typeof m.content === 'string' && m.content.trim()).slice(-40).map(m => ({role: m.role, content: clean(m.content, m.role === 'user' ? LIMIT : 2200), sources: Array.isArray(m.sources) ? m.sources.slice(0, 8) : [], context: m.context})).filter(m => m.content) : [];
      return {messages, selected: normalizeNews(saved?.selected)};
    } catch { return {messages: [], selected: null}; }
  }
  let {messages, selected} = restore();
  let busy = false;
  let failed = '';
  let retryPayload = null;
  let initialized = false;

  function persist() {
    try { sessionStorage.setItem(storageKey(), JSON.stringify({messages: messages.slice(-40), selected})); } catch {}
  }
  function scrollBottom() {
    const thread = $('chat-thread');
    if (thread) thread.scrollTop = thread.scrollHeight;
  }
  function sourceList(sources, context) {
    const wrap = node('div', 'chat-evidence');
    if (Array.isArray(sources) && sources.length) {
      const details = node('details', 'chat-sources');
      details.open = true;
      details.append(node('summary', null, `参考依据 · ${sources.length} 条`));
      const list = node('ul', 'chat-source-list');
      for (const source of sources.slice(0, 8)) {
        const row = node('li', 'chat-source');
        const title = clean(source?.title, 180) || '参考资料';
        const href = safeNewsUrl(source?.url);
        if (href) {
          const a = node('a', 'chat-source-link', `${title} ↗`);
          a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; row.append(a);
        } else row.append(node('span', 'chat-source-title', title));
        const meta = [source?.provider, source?.publishedAt, source?.note].filter(value => typeof value === 'string' && value).join(' · ');
        if (meta) row.append(node('small', null, meta));
        list.append(row);
      }
      details.append(list); wrap.append(details);
    }
    if (context && (context.market || context.news)) {
      const details = node('details', 'chat-context-status');
      details.append(node('summary', null, '本次回答的数据状态'));
      if (context.market) details.append(node('p', null, `行情：${clean(context.market, 160)}`));
      if (context.news) details.append(node('p', null, `快讯：${clean(context.news, 160)}`));
      wrap.append(details);
    }
    return wrap;
  }
  function render() {
    if (!initialized) return;
    const list = $('chat-messages');
    const welcome = $('chat-welcome');
    welcome.hidden = messages.length > 0;
    const output = document.createDocumentFragment();
    for (const message of messages) {
      const turn = node('article', `chat-turn ${message.role === 'user' ? 'chat-user' : 'chat-assistant'}`);
      const label = node('div', 'chat-turn-label', message.role === 'user' ? '你' : '肥肥');
      if (message.role === 'assistant') {
        const avatar = node('img', 'chat-avatar'); avatar.src = 'assets/pig/good.png?v=tone-20261128'; avatar.alt = '';
        label.prepend(avatar);
      }
      const bubble = node('div', 'chat-bubble', message.content);
      if (message.role === 'assistant') {
        const evidence = sourceList(message.sources, message.context);
        if (evidence.children.length) bubble.append(evidence);
        const related = window.FEIFEI_LEARN?.findRelated(message.content, 2) || [];
        if (related.length) {
          const panel = node('div', 'chat-related');
          panel.append(node('p', null, '顺便学懂这个知识点'));
          const completed = new Set(window.FEIFEI_LEARN.getState().completed);
          for (const lesson of related) {
            const button = node('button', null, `${lesson.title} · ${completed.has(lesson.id) ? '复习' : '+1 金币'}`);
            button.type = 'button';
            button.onclick = () => window.dispatchEvent(new CustomEvent('feifei:open-learning', {detail: {lessonId: lesson.id}}));
            panel.append(button);
          }
          bubble.append(panel);
        }
      }
      turn.append(label, bubble);
      output.append(turn);
    }
    if (busy) {
      const pending = node('article', 'chat-turn chat-assistant');
      pending.append(node('div', 'chat-turn-label', '肥肥'), node('div', 'chat-bubble chat-pending', '正在阅读行情与快讯，整理回答…'));
      output.append(pending);
    }
    if (failed) {
      const error = node('div', 'chat-error'); error.setAttribute('role', 'status');
      error.append(node('p', null, failed));
      if (retryPayload) {
        const button = node('button', 'chat-retry', '重试'); button.type = 'button'; button.onclick = () => requestReply(retryPayload);
        error.append(button);
      }
      output.append(error);
    }
    list.replaceChildren(output);
    const chip = $('chat-selection');
    chip.hidden = !selected;
    $('chat-selection-title').textContent = selected?.title || '新闻摘录';
    $('chat-selection-time').textContent = selected?.publishedAt || '发布时间未标注';
    $('chat-send').disabled = busy || !$('chat-input').value.trim();
    $('chat-new').disabled = busy;
    $('chat-clear-selection').disabled = busy;
    $('chat-status').textContent = busy ? '肥肥正在解读' : '看盘 · 新闻 · 金融入门';
    document.querySelectorAll('[data-chat-prompt]').forEach(button => { button.disabled = busy; });
    requestAnimationFrame(scrollBottom);
  }
  function makePayload() {
    const recent = messages.slice(-9).map(({role, content}) => ({role, content}));
    const payload = {messages: recent, selectedNews: selected};
    const encoder = new TextEncoder();
    while (recent.length > 1 && encoder.encode(JSON.stringify(payload)).byteLength > 22_000) recent.shift();
    return payload;
  }
  async function requestReply(payload) {
    if (busy || !payload) return;
    const generation = accountGeneration;
    busy = true; failed = ''; retryPayload = payload; render();
    try {
      if (location.protocol === 'file:') throw new Error('请从本地预览服务或已部署的网页版打开看盘，静态文件无法调用 AI。');
      const response = await fetch('/api/chat', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(payload), signal: AbortSignal.timeout(42_000)});
      const data = await response.json().catch(() => null);
      if (generation !== accountGeneration) return;
      if (!response.ok || !data?.ok || !clean(data.answer, 2200)) throw new Error(data?.message || '看盘接口暂不可用。若刚更新本地代码，请先重启预览服务。');
      messages.push({role: 'assistant', content: clean(data.answer, 2200), sources: Array.isArray(data.sources) ? data.sources.slice(0, 8) : [], context: data.context});
      messages = messages.slice(-40); retryPayload = null; persist();
    } catch (error) {
      if (generation !== accountGeneration) return;
      failed = error?.name === 'TimeoutError' ? '肥肥回答超时，请稍后重试。' : error?.message === 'Failed to fetch' ? '无法连接本地或线上服务，请检查网络。' : clean(error?.message, 180) || '肥肥暂时无法回答，请重试。';
    } finally { if (generation === accountGeneration) {busy = false; render();} }
  }
  function send(value) {
    const question = clean(value, LIMIT);
    if (busy || !question) return false;
    messages.push({role: 'user', content: question}); messages = messages.slice(-40);
    $('chat-input').value = ''; updateInput(); persist();
    requestReply(makePayload()); return true;
  }
  function updateInput() {
    const input = $('chat-input');
    $('chat-length').textContent = `${input.value.length}/${LIMIT}`;
    $('chat-send').disabled = busy || !input.value.trim();
  }
  function selectNews(item) {
    if (busy) return false;
    selected = normalizeNews(item);
    if (!selected) return false;
    persist(); render();
    return send(`请用新手能听懂的话解读这条新闻：「${selected.title || selected.summary.slice(0, 100)}」。它讲了什么，为什么值得关注？`);
  }
  function init() {
    if (initialized || !$('chat-form')) return;
    initialized = true;
    $('chat-form').addEventListener('submit', event => { event.preventDefault(); send($('chat-input').value); });
    $('chat-input').addEventListener('input', updateInput);
    $('chat-input').addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); send(event.target.value); }
    });
    document.querySelectorAll('[data-chat-prompt]').forEach(button => button.addEventListener('click', () => send(button.dataset.chatPrompt)));
    $('chat-new').addEventListener('click', () => { if (busy) return; messages = []; selected = null; failed = ''; retryPayload = null; persist(); render(); $('chat-input').focus(); });
    $('chat-clear-selection').addEventListener('click', () => { if (busy) return; selected = null; persist(); render(); });
    updateInput(); render();
  }
  window.FEIFEI_CHAT = {init, selectNews, ask: question => {
    if (busy) return false;
    selected = null; persist();
    return send(question);
  }, activate: () => { init(); render(); requestAnimationFrame(scrollBottom); }};
  window.addEventListener?.('feifei:auth-change', event => {
    const next = event.detail?.user?.id || null;
    if (next === accountId) return;
    persist(); accountId = next; accountGeneration++;
    ({messages, selected} = restore());
    busy = false; failed = ''; retryPayload = null;
    if (initialized) {$('chat-input').value = '';updateInput();render();}
  });
})();
