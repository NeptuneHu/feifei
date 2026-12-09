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
    return title || summary ? {title, summary, publishedAt: clean(item.publishedAt || item.published_at, 80), url: safeNewsUrl(item.url), lessonId: clean(item.lessonId, 48)} : null;
  }
  function restore() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey()) || 'null');
      const messages = Array.isArray(saved?.messages) ? saved.messages.filter(m => ['user', 'assistant'].includes(m?.role) && typeof m.content === 'string' && m.content.trim()).slice(-40).map(m => ({role: m.role, content: clean(m.content, m.role === 'user' ? LIMIT : 2200), sources: Array.isArray(m.sources) ? m.sources.slice(0, 8) : [], context: m.context, question: clean(m.question, LIMIT), noteId: m.noteId, lessonId: clean(m.lessonId, 48)})).filter(m => m.content) : [];
      return {messages, selected: normalizeNews(saved?.selected), closeDate: saved?.closeDate ?? null};
    } catch { return {messages: [], selected: null, closeDate: null}; }
  }
  let {messages, selected, closeDate} = restore();
  let busy = false;
  let failed = '';
  let retryPayload = null;
  let initialized = false;
  const nativeChat = window.webkit?.messageHandlers?.pet;
  let nextNativeRequest = 0;
  const nativeRequests = new Map();

  if (nativeChat) {
    window.onNativeChat = (id, status, data) => {
      const request = nativeRequests.get(id);
      if (!request) return;
      nativeRequests.delete(id);
      clearTimeout(request.timer);
      request.resolve({ok: status >= 200 && status < 300, data});
    };
  }

  function requestNative(type, payload, timeout, timeoutMessage) {
    return new Promise((resolve, reject) => {
      const id = ++nextNativeRequest;
      const timer = setTimeout(() => {
        nativeRequests.delete(id);
        const error = new Error(timeoutMessage);
        error.name = 'TimeoutError';
        reject(error);
      }, timeout);
      nativeRequests.set(id, {resolve, timer});
      try {
        nativeChat.postMessage({type, id, payload});
      } catch (error) {
        nativeRequests.delete(id);
        clearTimeout(timer);
        reject(error);
      }
    });
  }

  async function requestChat(payload) {
    if (nativeChat) return requestNative('chat', payload, 42_000, '肥肥回答超时，请稍后重试。');
    if (location.protocol === 'file:') throw new Error('请从本地预览服务或已部署的网页版打开看盘，静态文件无法调用 AI。');
    const response = await fetch('/api/chat', {
      method: 'POST', headers: {'content-type': 'application/json'},
      body: JSON.stringify(payload), signal: AbortSignal.timeout(42_000)
    });
    return {ok: response.ok, data: await response.json().catch(() => null)};
  }

  function persist() {
    try { sessionStorage.setItem(storageKey(), JSON.stringify({messages: messages.slice(-40), selected, closeDate})); } catch {}
  }
  function inPetPanel() {
    return $('view-reading')?.parentElement?.id === 'pet-chat';
  }
  function scrollBottom() {
    const thread = $('chat-thread');
    if (!thread) return;
    const latest = $('chat-messages').lastElementChild;
    if (inPetPanel() && latest?.offsetHeight > thread.clientHeight) {
      thread.scrollTop += latest.getBoundingClientRect().top - thread.getBoundingClientRect().top - 7;
    } else {
      thread.scrollTop = thread.scrollHeight;
    }
  }
  function sourceList(sources, context) {
    const wrap = node('div', 'chat-evidence');
    if (Array.isArray(sources) && sources.length) {
      const details = node('details', 'chat-sources');
      details.open = !inPetPanel();
      details.append(node('summary', null, `参考依据 · ${sources.length} 条`));
      const list = node('ul', 'chat-source-list');
      for (const source of sources.slice(0, 8)) {
        const row = node('li', 'chat-source');
        const title = clean(source?.title, 180) || '参考资料';
        const href = source?.url === 'https://tushare.pro/document/2?doc_id=27' ? source.url : safeNewsUrl(source?.url);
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
  const noteButton = (label, action) => {
    const button = node('button', 'text-button', label);
    button.type = 'button';
    button.addEventListener('click', action);
    return button;
  };
  async function notesRequest(payload) {
    if (nativeChat) {
      const {ok, data} = await requestNative('notes', payload, 5000, '读取本地笔记超时。');
      if (!ok || !Array.isArray(data?.notes)) throw new Error('笔记操作失败，请重试。最多可保存 100 条。');
      return data.notes;
    }
    const key = storageKey() + ':notes';
    const notes = JSON.parse(localStorage.getItem(key) || '[]');
    if (payload.action === 'list') return notes;
    let updated = notes;
    const existing = notes.find(note => note.id === payload.id);
    if (payload.action === 'save' && !existing) {
      if (notes.length >= 100) throw new Error('最多可保存 100 条笔记。');
      updated = [{id:payload.id, content:payload.content, memo:'', createdAt:Date.now()}, ...notes];
    }
    if (payload.action === 'edit') updated = notes.map(note => note.id === payload.id ? {...note, memo:payload.memo} : note);
    if (payload.action === 'delete') updated = notes.filter(note => note.id !== payload.id);
    localStorage.setItem(key, JSON.stringify(updated));
    return updated;
  }
  function renderNotes(notes, openId) {
    const list = $('chat-notes-list');
    list.replaceChildren();
    if (!notes.length) { list.append(node('p', null, '还没有学习笔记。可以在肥肥的回答下保存。')); return; }
    for (const note of notes) {
      const details = node('details', 'chat-note');
      details.open = note.id === openId;
      const stamp = new Intl.DateTimeFormat('zh-CN', {dateStyle:'medium'}).format(note.createdAt);
      const body = note.content;
      details.append(node('summary', null, body.question), node('small', null, stamp), node('p', 'chat-note-answer', body.answer));
      const evidence = sourceList(body.sources, body.context);
      if (evidence.children.length) details.append(evidence);
      const field = node('label', 'chat-note-memo', '我的备注');
      const memo = node('textarea');
      memo.rows = 2; memo.maxLength = 500; memo.value = note.memo;
      field.append(memo);
      const actions = node('div', 'chat-note-actions');
      actions.append(noteButton('保存备注', () => updateNotes({action:'edit', id:note.id, memo:memo.value.trim()}, '备注已保存。', note.id)),
        noteButton('删除笔记', () => {
          if (window.confirm('删除这条学习笔记？')) updateNotes({action:'delete', id:note.id}, '笔记已删除。');
        }));
      details.append(field, actions);
      list.append(details);
    }
  }
  async function updateNotes(payload, success = '', openId) {
    const status = $('chat-notes-status');
    const generation = accountGeneration;
    status.textContent = '正在读取本地笔记…';
    if (payload.action === 'list') $('chat-notes-list').replaceChildren();
    try {
      const notes = await notesRequest(payload);
      if (generation !== accountGeneration) return;
      renderNotes(notes, openId);
      status.textContent = success;
    } catch (error) {
      if (generation === accountGeneration) status.textContent = error.message || '笔记暂不可用。';
    }
  }
  function saveNote(message, question) {
    return async event => {
      const button = event.currentTarget;
      const generation = accountGeneration;
      button.disabled = true;
      const status = $('chat-note-status');
      status.hidden = false;
      try {
        message.noteId ||= crypto.randomUUID();
        const {content: answer, sources, context} = message;
        await notesRequest({action:'save', id:message.noteId, content:{question, answer, sources, context}});
        if (generation !== accountGeneration) return;
        persist();
        status.textContent = '已保存，可在「学习笔记」复习。';
      } catch (error) {
        if (generation === accountGeneration) status.textContent = error.message || '笔记保存失败。';
      } finally { button.disabled = false; }
    };
  }
  function render() {
    if (!initialized) return;
    const list = $('chat-messages');
    const welcome = $('chat-welcome');
    welcome.hidden = messages.length > 0;
    const output = document.createDocumentFragment();
    let question = '';
    for (const message of messages) {
      if (message.role === 'user') question = message.content;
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
        const featuredLesson = window.FEIFEI_LEARNING_CORE?.byId.get(message.lessonId);
        const discovered = window.FEIFEI_LEARN?.findRelated(message.content, 2) || [];
        const related = featuredLesson ? [featuredLesson, ...discovered.filter(lesson => lesson.id !== featuredLesson.id)].slice(0, 2) : discovered;
        if (related.length) {
          const panel = node('div', 'chat-related');
          panel.append(node('p', null, '顺便学懂这个知识点'));
          const completed = new Set(window.FEIFEI_LEARN.getState().completed);
          for (const lesson of related) {
            const button = node('button', null, nativeChat ? `学习：${lesson.title} ↗`
              : `${lesson.title} · ${completed.has(lesson.id) ? '复习' : '+1 金币'}`);
            button.type = 'button';
            button.onclick = () => window.dispatchEvent(new CustomEvent('feifei:open-learning', {detail: {lessonId: lesson.id}}));
            const concept = node('button','graph-article-link',lesson.title+' · 图谱');
            concept.type='button';concept.onclick=()=>window.dispatchEvent(new CustomEvent('feifei:open-graph',{detail:{id:lesson.id}}));
            panel.append(button);
            if (!nativeChat) panel.append(concept);
          }
          bubble.append(panel);
        }
        if ($('chat-notes-open') && (message.question || question)) {
          bubble.append(noteButton('保存为笔记', saveNote(message, message.question || question)));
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
        const button = node('button', 'chat-retry', '重试'); button.type = 'button'; button.onclick = () => requestReply(retryPayload?.body, retryPayload?.lessonId);
        error.append(button);
      }
      output.append(error);
    }
    list.replaceChildren(output);
    const chip = $('chat-selection');
    chip.hidden = !selected && !closeDate;
    $('chat-selection-title').textContent = closeDate ? 'A 股收盘' : selected?.title || '新闻摘录';
    $('chat-selection-time').textContent = closeDate || selected?.publishedAt || '发布时间未标注';
    $('chat-send').disabled = busy || !$('chat-input').value.trim();
    $('chat-new').disabled = busy;
    $('chat-clear-selection').disabled = busy;
    $('chat-status').textContent = busy ? '肥肥正在解读' : '看盘 · 新闻 · 金融入门';
    document.querySelectorAll('[data-chat-prompt]').forEach(button => { button.disabled = busy; });
    requestAnimationFrame(scrollBottom);
  }
  function makePayload() {
    const recent = messages.slice(-9).map(({role, content}) => ({role, content}));
    const {lessonId: _lessonId, ...news} = selected || {};
    const payload = {messages: recent, selectedNews: selected ? news : null};
    if (closeDate) payload.closeDate = closeDate;
    const encoder = new TextEncoder();
    while (recent.length > 1 && encoder.encode(JSON.stringify(payload)).byteLength > 22_000) recent.shift();
    return payload;
  }
  async function requestReply(payload, lessonId = selected?.lessonId) {
    if (busy || !payload) return;
    const generation = accountGeneration;
    busy = true; failed = ''; retryPayload = {body:payload, lessonId}; render();
    try {
      const {ok, data} = await requestChat(payload);
      if (generation !== accountGeneration) return;
      if (!ok || !data?.ok || !clean(data.answer, 2200)) throw new Error(data?.message || '看盘接口暂不可用。若刚更新本地代码，请先重启预览服务。');
      messages.push({role: 'assistant', question:payload.messages.at(-1).content, content: clean(data.answer, 2200), sources: Array.isArray(data.sources) ? data.sources.slice(0, 8) : [], context: data.context, lessonId});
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
  function selectNews(item, lesson) {
    if (busy) return false;
    selected = normalizeNews({...item, lessonId:lesson?.id});
    if (!selected) return false;
    closeDate = null;
    persist(); render();
    const headline = selected.title || selected.summary.slice(0, 100);
    return send(lesson
      ? `请根据这条新闻的摘录：「${headline}」，用新手能听懂的话讲解与课程「${lesson.title}」相关的财经概念，再说明这个概念和新闻有什么关系。`
      : `请用新手能听懂的话解读这条新闻：「${headline}」。它讲了什么，为什么值得关注？`);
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
    $('chat-new').addEventListener('click', () => { if (busy) return; messages = []; selected = null; closeDate = null; failed = ''; retryPayload = null; persist(); render(); $('chat-input').focus(); });
    $('chat-clear-selection').addEventListener('click', () => { if (busy) return; selected = null; closeDate = null; persist(); render(); });
    $('chat-notes-open')?.addEventListener('click', () => { $('chat-notes').showModal(); updateNotes({action:'list'}); });
    updateInput(); render();
  }
  window.FEIFEI_CHAT = {init, selectNews, explainClose: date => {
    if (busy) return false;
    selected = null;
    closeDate = date;
    return send('请用新手能听懂的话解释这天的涨跌家数，以及它能告诉我们什么。');
  }, ask: question => {
    if (busy) return false;
    selected = null; closeDate = null; persist();
    return send(question);
  }, activate: () => { init(); render(); requestAnimationFrame(scrollBottom); }};
  window.addEventListener?.('feifei:auth-change', event => {
    const next = event.detail?.user?.id || null;
    if (next === accountId) return;
    persist(); accountId = next; accountGeneration++;
    ({messages, selected, closeDate} = restore());
    busy = false; failed = ''; retryPayload = null;
    if ($('chat-notes')?.open) $('chat-notes').close();
    if ($('chat-note-status')) $('chat-note-status').hidden = true;
    if (initialized) {$('chat-input').value = '';updateInput();render();}
  });
})();
