/* Local brief. Remote sentences are inserted with textContent, never innerHTML. */
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const native = !!window.webkit?.messageHandlers?.pet;
const petMode = new URLSearchParams(location.search).has('pet');
const bridge = (type, value = {}) => window.webkit?.messageHandlers?.pet?.postMessage({type, ...value});
let saved = {};
try { saved = JSON.parse(localStorage.getItem('feifei-preferences') || '{}') || {}; } catch {}
if (native && window.FEIFEI_NATIVE_PREFS && typeof window.FEIFEI_NATIVE_PREFS === 'object') saved = window.FEIFEI_NATIVE_PREFS;
let prefs = {
  notify: typeof saved.notify === 'boolean' ? saved.notify : true,
  quiet: typeof saved.quiet === 'boolean' ? saved.quiet : false,
  float: typeof saved.float === 'boolean' ? saved.float : true,
  size: Math.max(75, Math.min(125, Number(saved.size) || 100)),
  cardHeight: Math.max(220, Math.min(1200, Number(saved.cardHeight) || 460)),
  position: saved.position && Number.isFinite(saved.position.x) && Number.isFinite(saved.position.y) ? saved.position : null,
  seen: typeof saved.seen === 'string' ? saved.seen : '',
  nudged: typeof saved.nudged === 'string' ? saved.nudged : '',
  dailyAt: /^([01]\d|2[0-3]):[0-5]\d$/.test(saved.dailyAt) ? saved.dailyAt : '14:00',
  sectors: Array.isArray(saved.sectors) ? saved.sectors.filter((id) => typeof id === 'string') : [],
  stocks: Array.isArray(saved.stocks) ? saved.stocks.filter((code) => /^\d{6}$/.test(code)).slice(0, 6) : []
};
let selectedAppearance = native ? (window.FEIFEI_NATIVE_APPEARANCE || 'small') : (window.FEIFEI_LEARN?.getSelectedPet() || 'small');
let mood = 'good', period = 'daily', activeView = 'today', isDesktop = false, toastTimer;
let focusIndex = '上证指数';
const moods = {
  good: {alt: '肥肥，市场偏暖', speech: '偏暖'},
  bad: {alt: '肥肥，市场偏冷', speech: '偏冷'},
  uncertain: {alt: '肥肥，涨跌互现', speech: '冷暖相间'}
};
const {indexFeeds: INDEX_FEED, marketMood, snapshotIssue} = window.FEIFEI_MARKET;
const liveByName = new Map();
const HOSTS = new Set(['www.stats.gov.cn', 'www.pbc.gov.cn', 'www.federalreserve.gov', 'yunhq.sse.com.cn', 'www.szse.cn']);
const QUOTE_NAMES = INDEX_FEED.map(({name}) => name);
const EASTMONEY_FLASH = 'https://np-weblist.eastmoney.com/comm/web/getFastNewsList?client=web&biz=web_724&fastColumn=102&sortEnd=&pageSize=20&req_trace=1710315450384';
const FLASH_KEY = 'feifei-flash';
let brief = null;
let flashBrief = null;
let flashTimer = 0;
let sectors = [];

function allowedUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && HOSTS.has(parsed.hostname) && parsed.pathname.length > 1 && !parsed.username;
  } catch {
    return false;
  }
}
function finite(value) {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}
function validStory(story) {
  if (!story) return false;
  const keys = ['title', 'text', 'evidence', 'publisher', 'publishedAt', 'url', 'checkedAt', 'status', 'tag'];
  if (!keys.every((key) => typeof story[key] === 'string' && story[key].trim())) return false;
  return story.text.length >= 40 && story.text.length <= 500 && story.text === story.evidence && story.status === '已与原文核对' && allowedUrl(story.url);
}
function validQuote(quote) {
  if (!quote) return false;
  const last = finite(quote.last), prev = finite(quote.prevClose), change = finite(quote.change), pct = finite(quote.changePercent);
  if (last == null || prev == null || change == null || pct == null || prev === 0) return false;
  if (Math.abs((last - prev) - change) > 0.05) return false;
  if (Math.abs((change / prev) * 100 - pct) > 0.05) return false;
  if (typeof quote.session !== 'string' || !quote.session.includes('快照')) return false;
  if (typeof quote.name !== 'string' || typeof quote.asOf !== 'string' || typeof quote.sourceName !== 'string') return false;
  return allowedUrl(quote.sourceUrl);
}
function cleanDigest(rows, day) {
  if (!Array.isArray(rows) || rows.length > 20 || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return [];
  const end = Date.parse(day + 'T14:00:00+08:00');
  const seen = new Set();
  return rows.filter(item => {
    const id = String(item?.id || '');
    const time = Date.parse(String(item?.publishedAt || '').replace(' ', 'T') + '+08:00');
    if (!/^\d{14,24}$/.test(id) || seen.has(id) || eastmoneyHref(item?.url) !== 'https://finance.eastmoney.com/a/' + id + '.html' ||
        !Number.isFinite(time) || time <= end - 86400000 || time > end ||
        !['人工智能与科技','商业与财经'].includes(item.category) || !['domestic','international'].includes(item.scope) ||
        !['title','excerpt','insight'].every(key => typeof item[key] === 'string' && item[key].trim() && item[key].length <= 300)) return false;
    seen.add(id);
    return true;
  });
}
function acceptBrief(data) {
  if (!data || data.status !== 'published' || !data.editions) return null;
  const clean = (edition) => {
    if (!edition || (edition.status !== 'published' && edition.status !== 'not_published')) return null;
    const stories = Array.isArray(edition.stories) ? edition.stories.filter(validStory) : [];
    const markdown = typeof edition.markdown === 'string' ? edition.markdown.trim() : '';
    const digest = cleanDigest(edition.digest, String(data.date || data.generatedAt || '').slice(0, 10));
    if (edition.status === 'published' && !stories.length && !markdown && !digest.length) return null;
    if (edition.status === 'not_published' && (stories.length || markdown || digest.length)) return null;
    return {status: edition.status, title: String(edition.title || ''), context: String(edition.context || ''), overview: String(edition.overview || ''), stories, markdown, digest, limitations: String(edition.limitations || '').slice(0, 1100)};
  };
  const previous = data.editions.daily || data.editions[data.activeEdition] || data.editions.noon;
  const daily = clean(previous);
  if (!daily) return null;
  daily.title = '科技与财经简报';
  daily.context = data.editions.daily?.context || '每日一期';
  return {
    generatedAt: String(data.generatedAt || ''),
    date: String(data.date || data.generatedAt || '').slice(0, 10),
    activeEdition: 'daily',
    editions: {daily},
    quotes: Array.isArray(data.quotes) ? data.quotes.filter(validQuote) : []
  };
}
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}
function edition() {
  return brief ? brief.editions[period] : null;
}
function shownTime(value) {
  return String(value || '').replace(/（[^）]*）/g, '').trim();
}
function briefClock(iso) {
  const match = String(iso || '').match(/(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  return match ? `${match[1]}.${match[2]} ${match[3]}:${match[4]}` : '';
}

function dayKey(now) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
function clockMinutes(value) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value || '');
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}
function dueId(now = new Date()) {
  const bj = beijingParts(now);
  const minutes = bj.hh * 60 + bj.mm;
  const day = `${bj.y}-${String(bj.m).padStart(2,'0')}-${String(bj.d).padStart(2,'0')}`;
  const time = clockMinutes(prefs.dailyAt);
  if (time == null || minutes < time) return '';
  if (!brief || brief.date !== day) return '';
  return `${day}-daily`;
}
function paintClocks() {
  const text = `每天 ${prefs.dailyAt} 提醒`;
  $$('[data-clock-label]').forEach((node) => { node.textContent = text; });
  $$('[data-clock]').forEach((node) => {
    if (document.activeElement !== node) node.value = prefs.dailyAt;
  });
}
function savePreferences() {
  try { localStorage.setItem('feifei-preferences', JSON.stringify(prefs)); } catch {}
  if (native) bridge('savePreferences', {preferences: prefs});
}
function persist() {
  savePreferences();
  applyPrefs();
}
function applyPrefs() {
  document.body.classList.toggle('quiet', prefs.quiet);
  $$('[data-pref="notify"]').forEach((el) => { el.checked = prefs.notify; });
  $$('[data-pref="quiet"]').forEach((el) => { el.checked = prefs.quiet; });
  $$('[data-pref="float"]').forEach((el) => { el.checked = prefs.float; });
  $$('[data-pref="size"]').forEach((el) => { el.value = prefs.size; });
  $('#pet-widget').style.setProperty('--pet-scale', prefs.size / 100);
  if (!native) $('#pet-card').style.setProperty('--pet-card-height', prefs.cardHeight + 'px');
  const preview = $('#settings-pet-preview');
  if (preview) preview.style.setProperty('--pet-preview-scale', prefs.size / 100);
  const sizeLabel = $('#preview-size');
  if (sizeLabel) sizeLabel.textContent = `${prefs.size}%`;
  paintClocks();
  syncNative();
}
function syncNative() {
  if (!native) return;
  requestAnimationFrame(() => {
    const card = $('#pet-card');
    const open = !card.hidden;
    bridge('metrics', {
      size: prefs.size,
      open,
      float: prefs.float,
      cardHeight: prefs.cardHeight
    });
  });
}
// The native host owns the effective height, which may be limited by the screen.
// Never measure the collapsed WebView to determine the requested height.
window.onNativeCardHeight = (height, save = false) => {
  if (!Number.isFinite(height) || height <= 0) return;
  $('#pet-card').style.setProperty('--pet-card-height', height + 'px');
  if (save) {
    prefs.cardHeight = Math.max(220, Math.min(1200, height));
    savePreferences();
  }
};
function setPetCardHeight(height, save = false) {
  prefs.cardHeight = Math.max(220, Math.min(1200, height));
  if (native) syncNative();
  else {
    $('#pet-card').style.setProperty('--pet-card-height', prefs.cardHeight + 'px');
    clampPet();
  }
  if (save) savePreferences();
}
function toast(text) {
  clearTimeout(toastTimer);
  $('#toast').textContent = text;
  $('#toast').hidden = false;
  toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 3200);
}
function dialog(title, body, label = '信息说明') {
  $('#dialog-title').textContent = title;
  $('#dialog-label').textContent = label;
  const box = $('#dialog-body');
  box.replaceChildren();
  if (typeof body === 'string') box.innerHTML = body;
  else box.append(body);
  if (!$('#detail-dialog').open) $('#detail-dialog').showModal();
}
function sourceLink(url, label) {
  const link = el('a', 'text-button', label);
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function setPetChat(open) {
  const slot = $('#pet-chat');
  if (slot.hidden === !open) return;
  const reading = $('#view-reading');
  if (open) slot.append(reading);
  else $('#view-learning').before(reading);
  reading.hidden = !(open || activeView === 'reading');
  slot.hidden = !open;
  $('#pet-card').classList.toggle('pet-chat-open', open);
  $('#pet-card-label').hidden = open;
  $('#pet-chat-back').hidden = !open;
  $('#pet-chat-web').hidden = !open;
}
function openChat(item, lesson) {
  if ($('#detail-dialog').open) $('#detail-dialog').close();
  if (native || isDesktop) {
    if ($('#pet-card').hidden) toggleCard(true);
    setPetChat(true);
    window.FEIFEI_CHAT?.activate();
    if (!item) {
      if (native) bridge('chatFocus');
      else if (window.matchMedia('(pointer:fine)').matches) $('#chat-input').focus({preventScroll:true});
    }
  } else {
    view('reading');
  }
  if (item && !window.FEIFEI_CHAT?.selectNews(item, lesson)) toast('肥肥还在回答上一条消息，请稍后再试。');
}
function chatAboutFlash(index) {
  const item = visibleFlashItems()[index];
  if (item) openChat(item);
}
function chatNewsButton(index, label = '让肥肥解读') {
  const button = el('button', 'text-button story-chat-button', label);
  button.type = 'button';
  button.dataset.chatNews = String(index);
  return button;
}
function showStory(index) {
  const story = edition()?.stories[index];
  if (!story) return;
  const body = el('div');
  body.append(el('p', null, story.text));
  body.append(el('p', null, `${story.publisher} · ${shownTime(story.publishedAt)}`));
  body.append(sourceLink(story.url, '打开原文 ↗'));
  dialog(story.title, body, story.publisher);
}
function shownIndex(name) {
  return liveByName.get(name) || brief?.quotes.find((item) => item.name === name) || archivedIssues().flatMap(issue=>issue.quotes).find(item=>item.name===name) || null;
}
function showQuote(name) {
  const quote = shownIndex(name);
  if (!quote) return;
  const body = el('div');
  body.append(el('p', null, `${quote.name}（${quote.code || ''}）`));
  body.append(el('p', null, `现价 ${quote.last}，前收 ${quote.prevClose}，涨跌额 ${quote.change}，涨跌幅 ${quote.changePercent}%。`));
  body.append(el('p', null, `更新时间：${quote.asOf}`));
  body.append(el('p', null, sessionLabel(quote.asOf)));
  body.append(el('p', null, quote.sourceName));
  dialog(quote.name, body, '行情快照');
}
function quoteCard(label, sub, quote, pick, source) {
  const cell = el('div', `index-card${pick === focusIndex ? ' focus' : ''}`);
  const hit = el('button', 'index-hit');
  hit.type = 'button';
  hit.dataset.pick = pick;
  hit.setAttribute('role', 'radio');
  hit.setAttribute('aria-checked', pick === focusIndex ? 'true' : 'false');
  hit.tabIndex = pick === focusIndex ? 0 : -1;
  hit.append(el('span', null, label));
  if (sub) hit.append(el('small', 'index-name', sub));
  if (!quote) {
    hit.append(el('strong', null, '暂不可用'), el('b', null, '稍后更新'));
  } else {
    const change = finite(quote.change);
    const sign = change > 0 ? '+' : '';
    const tone = change > 0 ? 'up' : change < 0 ? 'down' : 'flat';
    hit.append(el('strong', tone, String(quote.last)));
    hit.append(el('b', tone, `${sign}${quote.change}  ${sign}${quote.changePercent}%`));
    hit.append(el('small', 'quote-asof', `${quote.asOf} · ${sessionLabel(quote.asOf)}`));

  }
  cell.append(hit);
  if (quote && source) {
    const button = el('button', 'text-button', '来源');
    button.type = 'button';
    if (source.quote) button.dataset.quote = source.quote;
    if (source.sector) button.dataset.sectorQuote = source.sector;
    cell.append(button);
  }
  return cell;
}
function renderQuotes() {
  const box = $('#index-board');
  if (!box) return;
  box.replaceChildren();
  let shown = 0;
  QUOTE_NAMES.forEach((name) => {
    const quote = shownIndex(name);
    if (quote) shown += 1;
    box.append(quoteCard(name, '', quote, name, quote ? {quote: name} : null));
  });
  box.classList.toggle('waiting', shown === 0);
  window.FEIFEI_MOTION?.jellyIndices(focusIndex);
}
function loadSectors() {
  const rows = Array.isArray(window.FEIFEI_SECTORS?.sectors) ? window.FEIFEI_SECTORS.sectors : [];
  sectors = rows.filter((item) => item && typeof item.id === 'string' && typeof item.label === 'string' && validQuote(item));
  const known = new Set(sectors.map((item) => item.id));
  prefs.sectors = prefs.sectors.filter((id) => known.has(id));
}
function showSector(id) {
  const quote = sectors.find((item) => item.id === id);
  if (!quote) return;
  const body = el('div');
  const title = quote.name === quote.label ? `${quote.name}（${quote.code}）` : `${quote.label} · ${quote.name}（${quote.code}）`;
  body.append(el('p', null, title));
  body.append(el('p', null, `现价 ${quote.last}，前收 ${quote.prevClose}，涨跌额 ${quote.change}，涨跌幅 ${quote.changePercent}%。`));
  body.append(el('p', null, `更新时间：${quote.asOf}`));
  body.append(el('p', null, sessionLabel(quote.asOf)));
  body.append(el('p', null, quote.sourceName));
  dialog(quote.label, body, '行情快照');
}
function renderSectors() {
  const picks = $('#sector-picks');
  const box = $('#sector-quotes');
  const empty = $('#sector-empty');
  if (picks) {
    picks.replaceChildren();
    sectors.forEach((item) => {
      const on = prefs.sectors.includes(item.id);
      const button = el('button', on ? 'selected' : '');
      button.type = 'button';
      button.dataset.sector = item.id;
      button.setAttribute('aria-pressed', on ? 'true' : 'false');
      button.textContent = item.label;
      picks.append(button);
    });
  }
  if (empty) {
    empty.hidden = sectors.length > 0;
    empty.textContent = sectors.length ? '' : '板块行情暂不可用。';
  }
  if (!box) return;
  box.replaceChildren();
  const chosen = sectors.filter((item) => prefs.sectors.includes(item.id));
  if (!chosen.length) return;
  chosen.forEach((quote) => {
    box.append(quoteCard(quote.label, quote.name !== quote.label ? quote.name : '', quote, quote.name, {sector: quote.id}));
  });
  window.FEIFEI_MOTION?.jellyIndices(focusIndex);
}
function renderStories(stories) {
  const box = $('#stories');
  box.replaceChildren();
  stories.forEach((story, index) => {
    const article = el('article', 'story');
    const top = el('div', 'story-top');
    top.append(el('span', 'story-number', String(index + 1).padStart(2, '0')), el('span', 'story-tag', story.tag));
    const bottom = el('div', 'story-bottom');
    const actions = el('div', 'story-actions');
    const record = el('button', 'text-button', '查看来源 ↗');
    record.type = 'button';
    record.dataset.source = String(index);
    actions.append(sourceLink(story.url, '查看原文 ↗'), record);
    bottom.append(el('span', null, `${story.publisher} · ${shownTime(story.publishedAt)}`), actions);
    article.append(top, el('h3', null, story.title), el('p', null, story.text), bottom);
    box.append(article);
  });
  window.FEIFEI_MOTION?.list(box, '.story', box.closest('.brief-panel'), showStory);
}
function eastmoneyHref(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'finance.eastmoney.com') return '';
    if (parsed.username || parsed.password || !/^\/a\/\d+\.html$/.test(parsed.pathname)) return '';
    return parsed.href;
  } catch {
    return '';
  }
}
function visibleFlashItems() {
  return Array.isArray(flashBrief?.items) ? flashBrief.items.filter(item => item && (item.title || item.summary)).slice(0, 7) : [];
}
function flashHref(item) { return eastmoneyHref(item.url) || (item.archived && allowedUrl(item.url) ? item.url : ''); }
function flashPublisher(item) { return item.archived ? (item.publisher || '往期资料') : '东方财富'; }

function renderLearningLead() {
  const core = window.FEIFEI_LEARNING_CORE;
  const daily = brief?.editions.daily;
  const candidates = [
    ...visibleFlashItems().map(item => ({title:item.title || item.summary, summary:item.summary,
      publisher:flashPublisher(item), published_at:shownTime(item.published_at), url:flashHref(item)})),
    ...(daily?.digest || []).map(item => ({title:item.title, summary:item.excerpt,
      publisher:'东方财富', published_at:item.publishedAt, url:item.url})),
    ...(daily?.stories || []).map(item => ({title:item.title, summary:item.text,
      publisher:item.publisher, published_at:shownTime(item.publishedAt), url:item.url}))
  ];
  const today = shanghaiToday();
  const picked = core.pickStoryForLearning(candidates, today);
  const story = picked?.story;
  const lesson = picked?.lesson || core.byId.get('index');
  const key = JSON.stringify([story, lesson.id, today]);
  for (const card of $$('[data-learning-lead]')) {
    if (card.dataset.leadKey === key) continue;
    card.dataset.leadKey = key;
    card.querySelector('[data-lead-title]').textContent = story?.title || lesson.title;
    const concept = card.querySelector('[data-lead-concept]');
    concept.hidden = !story;
    concept.textContent = story ? '学懂：' + lesson.title : '';
    card.querySelector('[data-lead-meta]').textContent = story
      ? `${picked.date === today ? '' : '往期素材 · '}${story.published_at.slice(0, 16)} · ${story.publisher}`
      : '入门微课 · 从认识指数开始';
    const source = card.querySelector('[data-lead-source]');
    source.hidden = !story;
    if (story) source.href = story.url;
    else source.removeAttribute('href');
    const action = card.querySelector('[data-lead-action]');
    action.textContent = story ? '让肥肥讲懂' : '开始学习';
    action.onclick = () => {
      if (story) openChat(story, lesson);
      else window.dispatchEvent(new CustomEvent('feifei:open-learning', {detail:{lessonId:lesson.id}}));
    };
  }
}

function showFlash(index) {
  const item = visibleFlashItems()[index];
  if (!item) return;
  const body = el('div');
  const title = item.title || item.summary || '财经快讯';
  if (item.summary && item.summary !== title) body.append(el('p', null, item.summary));
  body.append(el('p', null, `${flashPublisher(item)} · ${item.published_at || ''}`));
  const href = flashHref(item);
  if (href) body.append(sourceLink(href, '打开原文 ↗'));
  body.append(chatNewsButton(index));
  dialog(title, body, flashPublisher(item));
}
function renderFlashStories(items) {
  const box = $('#stories');
  box.replaceChildren();
  items.forEach((item, index) => {
    const article = el('article', 'story');
    const top = el('div', 'story-top');
    const title = item.title || item.summary || '财经快讯';
    top.append(el('span', 'story-number', String(index + 1).padStart(2, '0')), el('span', 'story-tag', item.archived ? '往期资料' : '快讯'));
    const bottom = el('div', 'story-bottom');
    const actions = el('div', 'story-actions');
    const href = flashHref(item);
    if (href) actions.append(sourceLink(href, '查看原文 ↗'));
    actions.append(chatNewsButton(index));
    bottom.append(el('span', null, `${flashPublisher(item)} · ${item.published_at || ''}`), actions);
    article.append(top, el('h3', null, title));
    if (item.summary && item.summary !== title) article.append(el('p', null, item.summary));
    article.append(bottom);
    box.append(article);
  });
  window.FEIFEI_MOTION?.list(box, '.story', box.closest('.brief-panel'), showFlash);
}
function renderFlashPet(items) {
  const box = $('#pet-items');
  box.replaceChildren();
  items.forEach((item, index) => {
    const node = el('div', 'pet-item');
    const title = item.title || item.summary || '财经快讯';
    const record = el('button', null, '查看');
    record.type = 'button';
    record.dataset.source = String(index);
    node.append(el('b', null, title));
    if (item.summary && item.summary !== title) node.append(el('p', null, item.summary));
    node.append(el('span', null, `${flashPublisher(item)} · ${item.published_at || ''}`));
    const href = flashHref(item);
    if (href) node.append(sourceLink(href, '查看原文'));
    node.append(record);
    node.append(chatNewsButton(index, '解读'));
    box.append(node);
  });
  window.FEIFEI_MOTION?.list(box, '.pet-item', box.closest('.pet-scroll'), showFlash);
}
function paintFlash() {
  const box = $('#stories');
  const pet = $('#pet-items');
  if (!box || !pet) return;
  $('#brief-title').textContent = '财经快讯';
  $('#pet-title').textContent = '财经快讯';
  $('#pet-demo').textContent = '东方财富';
  if (!flashBrief) {
    $('#brief-context').textContent = '正在读取';
    $('#brief-stamp').textContent = '';
    $('#issue-mark').replaceChildren(document.createTextNode('—'), el('small', null, '条'));
    box.replaceChildren(el('p', 'story-empty', '正在读取财经快讯。'));
    pet.replaceChildren(el('p', 'story-empty', '正在读取财经快讯。'));
    return;
  }
  const items = visibleFlashItems();
  if (!flashBrief.ok || !items.length) {
    const message = flashBrief.message || '财经快讯暂不可用。';
    $('#brief-context').textContent = '东方财富';
    $('#brief-stamp').textContent = '';
    $('#issue-mark').replaceChildren(document.createTextNode('0'), el('small', null, '条'));
    box.replaceChildren(el('p', 'story-empty', message));
    pet.replaceChildren(el('p', 'story-empty', message));
    return;
  }
  const instant = Date.parse(flashBrief.as_of || '');
  const when = Number.isFinite(instant) ? new Intl.DateTimeFormat('zh-CN', {timeZone:'Asia/Shanghai', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hour12:false}).format(new Date(instant)) : '';
  if (flashBrief.archive) {
    $('#brief-title').textContent = '往期财经资料';
    $('#pet-title').textContent = '往期财经资料';
    $('#pet-demo').textContent = '非今日新闻';
    $('#brief-context').textContent = '当前快讯暂不可用 · 往期已核对资料';
  } else {
    $('#brief-context').textContent = flashBrief.from_cache ? (flashBrief.fetched_on === shanghaiToday() ? '本地快讯缓存' : `往期快讯缓存 · ${flashBrief.fetched_on || '日期未标注'}`) : '东方财富';
  }
  $('#brief-stamp').textContent = when ? `${when}（北京时间）` : '';
  $('#issue-mark').replaceChildren(document.createTextNode(String(items.length)), el('small', null, '条'));
  renderFlashStories(items);
  renderFlashPet(items);
}
function shanghaiToday() {
  const bj = beijingParts();
  return `${bj.y}-${String(bj.m).padStart(2, '0')}-${String(bj.d).padStart(2, '0')}`;
}
function readFlashCache() {
  try {
    const data = JSON.parse(localStorage.getItem(FLASH_KEY) || '');
    return data && Array.isArray(data.items) ? data : null;
  } catch {
    return null;
  }
}
function writeFlashCache(data) {
  try { localStorage.setItem(FLASH_KEY, JSON.stringify(data)); } catch {}
}
function flashItems(list) {
  const items = [];
  for (const row of list) {
    const title = String(row?.title || '').trim();
    const summary = String(row?.summary || '').trim();
    const code = String(row?.code || '').trim();
    if (!title && !summary) continue;
    items.push({
      title,
      summary,
      published_at: String(row?.showTime || '').trim(),
      url: /^\d+$/.test(code) ? `https://finance.eastmoney.com/a/${code}.html` : ''
    });
    if (items.length >= 7) break;
  }
  return items;
}
function useLocalFlash() {
  return location.protocol === 'file:' || location.hostname === '127.0.0.1' || location.hostname === 'localhost';
}
let nativeFlashID = 0;
const nativeFlashPending = new Map();
window.onNativeFlash = (id, payload) => {
  const callback = nativeFlashPending.get(id);
  if (callback) callback(payload);
};
function fetchNativeFlash() {
  return new Promise((resolve, reject) => {
    const id = ++nativeFlashID;
    const timer = setTimeout(() => {nativeFlashPending.delete(id); reject(new Error('timeout'));}, 13000);
    nativeFlashPending.set(id, payload => {
      clearTimeout(timer); nativeFlashPending.delete(id);
      payload ? resolve(payload) : reject(new Error('unavailable'));
    });
    bridge('flash', {id});
  });
}
async function fetchEastMoney(today) {
  // Both the local Node preview and the deployed site provide the same-origin API.
  // Direct fetch is retained only for old standalone local/file previews.
  let data;
  try {
    if (native && location.protocol === 'file:') data = await fetchNativeFlash();
    else {
      const res = await fetch(location.protocol === 'file:' ? EASTMONEY_FLASH : '/api/brief', {cache: 'no-store'});
      if (!res.ok) throw new Error(String(res.status));
      data = await res.json();
    }
  } catch (error) {
    if (!useLocalFlash() || location.protocol === 'file:') throw error;
    const res = await fetch(EASTMONEY_FLASH, {cache: 'no-store'});
    if (!res.ok) throw new Error(String(res.status));
    data = await res.json();
  }
  const items = Array.isArray(data.items) ? data.items : flashItems(data?.data?.fastNewsList || []);
  if (!items.length) throw new Error('empty');
  const saved = {ok: true, fetched_on: data.fetched_on || today, as_of: data.as_of || new Date().toISOString(), from_cache: false, items};
  writeFlashCache(saved);
  return saved;
}
function archivedFlash() {
  const stories = brief?.editions?.daily?.stories || [];
  if (!stories.length) return null;
  return {ok: true, archive: true, from_cache: true, fetched_on: brief.date, as_of: brief.generatedAt,
    items: stories.slice(0, 7).map(story => ({title: story.title, summary: story.text, publisher: story.publisher,
      published_at: story.publishedAt, url: story.url, archived: true}))};
}
async function loadFlash() {
  clearTimeout(flashTimer);
  const today = shanghaiToday();
  const cached = readFlashCache();
  const age = Date.now() - Date.parse(cached?.as_of || '');
  const fresh = cached?.items?.length && cached.fetched_on === today && age >= 0 && age < 10 * 60_000;
  if (fresh) {
    flashBrief = {...cached, ok: true, from_cache: true};
  } else {
    // News continues on weekends; only the market itself takes a break.
    if (!flashBrief && cached?.items?.length) {
      flashBrief = {...cached, ok: true, from_cache: true};
      paintFlash();
    }
    try {
      flashBrief = await fetchEastMoney(today);
    } catch {
      flashBrief = cached?.items?.length ? {...cached, ok: true, from_cache: true}
        : archivedFlash() || {ok: false, items: [], message: '财经快讯暂不可用。仍可以前往看盘学习金融知识。'};
    }
  }
  render();
  flashTimer = setTimeout(loadFlash, flashBrief.archive || !flashBrief.ok ? 120_000 : 10 * 60_000);
}
// Preserve the scheduled report's words and links without interpreting HTML.
function renderDailyMarkdown(box, markdown, pet = false) {
  box.replaceChildren();
  let article;
  const openSection = (title) => {
    article = el('article', pet ? 'pet-item' : 'story');
    if (title) article.append(el('h3', null, title));
    box.append(article);
  };
  const inline = (node, text) => {
    const pattern = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>]+)/g;
    let end = 0;
    for (const match of text.matchAll(pattern)) {
      node.append(document.createTextNode(text.slice(end, match.index).replace(/\*\*/g, '')));
      const url = match[2] || match[3];
      try {
        const parsed = new URL(url);
        if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error();
        const link = el('a', 'text-button', match[1] || url);
        link.href = parsed.href;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        node.append(link);
      } catch { node.append(document.createTextNode(match[0])); }
      end = match.index + match[0].length;
    }
    node.append(document.createTextNode(text.slice(end).replace(/\*\*/g, '')));
  };
  for (const raw of markdown.split('\n')) {
    const line = raw.trim();
    if (!line || /^---+$/.test(line)) continue;
    const heading = line.match(/^(#{1,6})\s+(.+)/);
    if (heading) {
      openSection(heading[2].replace(/\*\*/g, ''));
      if (heading[1].length <= 2 || heading[1].length >= 4) article.classList.add('brief-group');
      continue;
    }
    if (!article) openSection('');
    const photo = line.match(/^!\[([^\]]*)\]\((https:\/\/[^\s)]+)\)$/);
    if (photo) {
      try {
        const parsed = new URL(photo[2]);
        if (parsed.username || parsed.password) throw new Error();
        const img = el('img', 'brief-photo');
        img.alt = photo[1] || '新闻配图';
        img.loading = 'lazy';
        img.referrerPolicy = 'no-referrer';
        img.src = parsed.href;
        img.addEventListener('error', () => img.replaceWith(el('p', 'muted', '配图暂不可用，请查看图片出处。')), {once: true});
        article.append(img);
        continue;
      } catch {}
    }
    const paragraph = el('p');
    inline(paragraph, line);
    article.append(paragraph);
  }
  window.FEIFEI_MOTION?.list(box, pet ? '.pet-item' : '.story', box.closest(pet ? '.pet-scroll' : '.brief-panel'), (index) => {
    const row = box.querySelectorAll('article')[index];
    if (row) dialog(row.querySelector('h3')?.textContent || '科技与财经简报', row.cloneNode(true), brief.date);
  });
}
function signedPct(quote) {
  const pct = finite(quote.changePercent);
  return `${pct > 0 ? '+' : ''}${quote.changePercent}%`;
}
function shortIndex(name) {
  return {上证指数: '上证', 深证成指: '深成', 创业板指: '创业板'}[name] || name;
}
function marketSentence() {
  const rows = QUOTE_NAMES.map((name) => shownIndex(name)).filter(validQuote);
  if (!rows.length) return '指数暂不可用。';
  const parts = rows.map((quote) => `${shortIndex(quote.name)} ${signedPct(quote)}`);
  const pcts = rows.map((quote) => finite(quote.changePercent));
  let shape = '';
  if (rows.length >= 2 && pcts.every((value) => value > 0.05)) shape = '主要指数都在涨';
  else if (rows.length >= 2 && pcts.every((value) => value < -0.05)) shape = '主要指数都在跌';
  else if (rows.length >= 2 && pcts.every((value) => Math.abs(value) <= 0.05)) shape = '主要指数基本持平';
  else if (rows.length >= 2) shape = '涨跌不一';
  // 用最早的一笔说明整组行情的覆盖时间，避免一只新数据掩盖其余旧数据。
  const stamp = rows.map((quote) => quote.asOf).sort()[0] || '';
  const head = `${stamp} ${sessionLabel(stamp)}`;
  const body = shape ? `${parts.join('，')}，${shape}` : parts.join('，');
  return `${head}：${body}。`;
}
function renderPetMarket() {
  const line = $('#pet-line');
  const dash = $('#dash-line');
  const text = marketSentence();
  if (line) line.textContent = text;
  if (dash) dash.textContent = text;
  const box = $('#pet-quotes');
  if (!box) return;
  const rows = QUOTE_NAMES.map((name) => ({label: name, quote: shownIndex(name), quoteName: name}));
  sectors.filter((item) => prefs.sectors.includes(item.id)).forEach((item) => {
    rows.push({label: item.label, quote: validQuote(item) ? item : null, sectorId: item.id});
  });
  const key = rows.map(row => `${row.label}:${!!row.quote}`).join('|');
  const rebuild = box.dataset.rows !== key;
  if (rebuild) {
    box.replaceChildren();
    box.dataset.rows = key;
  }
  rows.forEach((row, index) => {
    const cell = rebuild ? el('button', 'pet-quote') : box.querySelectorAll('.pet-quote')[index];
    cell.type = 'button';
    cell.replaceChildren(el('span', null, row.label));
    if (!row.quote) {
      cell.append(el('b', null, '暂不可用'));
      cell.disabled = true;
    } else {
      const change = finite(row.quote.change);
      const tone = change > 0 ? 'up' : change < 0 ? 'down' : 'flat';
      cell.append(el('strong', tone, String(row.quote.last)));
      cell.append(el('b', tone, signedPct(row.quote)));
      if (row.quoteName) cell.dataset.quote = row.quoteName;
      if (row.sectorId) cell.dataset.sectorQuote = row.sectorId;
    }
    if (rebuild) box.append(cell);
  });
  if (rebuild) window.FEIFEI_MOTION?.list(box, '.pet-quote:not(:disabled)', box.closest('.pet-scroll'), (index) => {
    box.querySelectorAll('.pet-quote:not(:disabled)')[index]?.click();
  });
}

function renderPet(current) {
  const box = $('#pet-items');
  box.replaceChildren();
  if (!current || current.status !== 'published') {
    box.append(el('p', 'story-empty', current?.overview || '这一期还没有消息。'));
    return;
  }
  if (current.markdown) { renderDailyMarkdown(box, current.markdown, true); return; }
  current.stories.forEach((story, index) => {
    const item = el('div', 'pet-item');
    const record = el('button', null, '查看来源');
    record.type = 'button';
    record.dataset.source = String(index);
    item.append(el('b', null, story.title), el('p', null, story.text), el('span', null, `${story.publisher} · ${shownTime(story.publishedAt)}`), sourceLink(story.url, '查看原文'), record);
    box.append(item);
  });
  window.FEIFEI_MOTION?.list(box, '.pet-item', box.closest('.pet-scroll'), showStory);
}
function archivedIssues() {
  const rows = Array.isArray(window.FEIFEI_ARCHIVE) ? window.FEIFEI_ARCHIVE : [];
  const issues = new Map();
  for (const row of [...rows, window.FEIFEI_BRIEF]) {
    const issue = acceptBrief(row);
    if (issue?.editions?.daily?.status === 'published' && /^\d{4}-\d{2}-\d{2}$/.test(issue.date)) issues.set(issue.date, issue);
  }
  return [...issues.values()].sort((a, b) => b.date.localeCompare(a.date));
}
const BRIEF_TOPICS = [
  {id:'ai', label:'人工智能', keywords:/人工智能|大语言模型|大模型|智能体|生成式|机器学习|算力|具身智能|\bAI\b/i},
  {id:'chips', label:'芯片半导体', keywords:/芯片|半导体|晶圆|光刻|集成电路|英伟达|\bGPU\b/i},
  {id:'energy', label:'新能源', keywords:/新能源|电动汽车|纯电|光伏|风电|锂电|动力电池|储能|氢能|充电桩/i},
  {id:'rates', label:'货币与利率', keywords:/货币政策|利率|加息|降息|降准|美联储|国债|央行/i},
  {id:'companies', label:'公司与融资', keywords:/财报|业绩|净利润|营收|融资|并购|回购|辅导备案|\bIPO\b/i},
  {id:'trade', label:'国际贸易', keywords:/关税|国际贸易|出口管制|贸易协定|贸易谈判|跨境贸易|进出口|碳边境/i}
];
const BRIEF_TOPIC_KEY = 'feifei-brief-topics';
const BRIEF_TOPIC_PAGE_SIZE = 8;
let topicFilter = 'all';
let topicLimit = BRIEF_TOPIC_PAGE_SIZE;
let topicRenderKey = '';
const readBriefTopics = () => {
  try {
    const ids = JSON.parse(localStorage.getItem(BRIEF_TOPIC_KEY) || '[]');
    return new Set(BRIEF_TOPICS.filter(topic => Array.isArray(ids) && ids.includes(topic.id)).map(topic => topic.id));
  } catch { return new Set(); }
};
let followedBriefTopics = readBriefTopics();

function matchedBriefTopics(title, excerpt) {
  return BRIEF_TOPICS.filter(topic => topic.keywords.test(title + ' ' + excerpt));
}

function matchingBriefReports(issues, topics) {
  const seen = new Set();
  const reports = [];
  for (const issue of issues) {
    const daily = issue.editions.daily;
    for (const item of [...daily.digest, ...daily.stories]) {
      const excerpt = item.excerpt ?? item.text;
      const matches = matchedBriefTopics(item.title, excerpt).filter(topic => topics.has(topic.id));
      if (!matches.length || seen.has(item.url)) continue;
      seen.add(item.url);
      reports.push({item, issueDate:issue.date, excerpt, matches});
    }
  }
  return reports.sort((a, b) => b.issueDate.localeCompare(a.issueDate) ||
    b.item.publishedAt.localeCompare(a.item.publishedAt));
}

function updateTopicButton(button) {
  const topic = BRIEF_TOPICS.find(row => row.id === button.dataset.followBriefTopic);
  if (!topic) return;
  const followed = followedBriefTopics.has(topic.id);
  button.textContent = followed ? `已关注 ${topic.label}` : `＋ 关注${topic.label}`;
  button.setAttribute('aria-pressed', String(followed));
}

function topicFollowButton(topic) {
  const button = el('button', 'brief-topic-chip');
  button.type = 'button';
  button.dataset.followBriefTopic = topic.id;
  updateTopicButton(button);
  return button;
}

function renderBriefTopicResults(issues) {
  const picker = $('#brief-topic-picker');
  if (!picker) return;
  if (!picker.childElementCount) picker.append(...BRIEF_TOPICS.map(topicFollowButton));
  if (topicFilter !== 'all' && !followedBriefTopics.has(topicFilter)) topicFilter = 'all';
  const key = JSON.stringify([[...followedBriefTopics], topicFilter, topicLimit, issues.map(i => [i.date, i.generatedAt])]);
  if (key === topicRenderKey) return;
  topicRenderKey = key;

  const filters = $('#brief-topic-filter');
  const results = $('#brief-topic-results');
  const status = $('#brief-topic-status');
  const more = $('#brief-topic-more');
  filters.replaceChildren();
  results.replaceChildren();
  more.hidden = true;
  filters.hidden = !followedBriefTopics.size;
  if (!followedBriefTopics.size) {
    status.textContent = '关注感兴趣的主题，相关报道会集中在这里。';
    return;
  }

  const activeFilters = [{id:'all', label:'全部关注'}, ...BRIEF_TOPICS.filter(topic => followedBriefTopics.has(topic.id))];
  for (const topic of activeFilters) {
    const button = el('button', 'brief-topic-chip', topic.label);
    button.type = 'button';
    button.dataset.briefTopicFilter = topic.id;
    button.setAttribute('aria-pressed', String(topic.id === topicFilter));
    filters.append(button);
  }

  const selectedTopics = topicFilter === 'all' ? followedBriefTopics : new Set([topicFilter]);
  const reports = matchingBriefReports(issues, selectedTopics);
  status.textContent = reports.length ? `匹配到 ${reports.length} 篇历期报道 · 按标题和摘录匹配` : '已发布简报里暂时没有匹配报道。';
  for (const {item, issueDate, excerpt, matches} of reports.slice(0, topicLimit)) {
    const article = el('article', 'brief-topic-report');
    const actions = el('div', 'brief-topic-report-actions');
    const issueLink = el('button', 'text-button', '阅读本期简报');
    issueLink.type = 'button';
    issueLink.dataset.archive = issueDate;
    actions.append(sourceLink(item.url, '查看原文 ↗'), issueLink);
    const snippet = excerpt.length > 150 ? excerpt.slice(0, 150) + '…' : excerpt;
    article.append(
      el('p', 'brief-topic-meta', `${issueDate} 期 · ${matches.map(topic => topic.label).join(' / ')}`),
      el('h4', null, item.title), el('p', 'brief-topic-excerpt', snippet), actions
    );
    results.append(article);
  }
  more.hidden = reports.length <= topicLimit;
}

function changeBriefTopic(id) {
  if (!BRIEF_TOPICS.some(topic => topic.id === id)) return;
  if (followedBriefTopics.has(id)) followedBriefTopics.delete(id);
  else followedBriefTopics.add(id);
  try {
    localStorage.setItem(BRIEF_TOPIC_KEY, JSON.stringify([...followedBriefTopics]));
  } catch {}
  topicLimit = BRIEF_TOPIC_PAGE_SIZE;
  $$('[data-follow-brief-topic]').forEach(updateTopicButton);
  renderBriefTopicResults(archivedIssues());
}

function appendTopicActions(article, title, excerpt) {
  const topics = matchedBriefTopics(title, excerpt);
  if (!topics.length) return;
  const actions = el('div', 'brief-topic-chips');
  actions.append(...topics.map(topicFollowButton));
  article.append(actions);
}

function renderArchive() {
  const list = $('#archive-list');
  if (!list) return;
  list.replaceChildren();
  const intro = $('#archive-intro');
  const issues = archivedIssues();
  renderBriefTopicResults(issues);
  if (intro) intro.textContent = issues.length ? `共 ${issues.length} 期 · 最新已发布 ${issues[0].date}。尚未发布的日期不会显示。` : '暂无已发布简报。';
  for (const issue of issues) {
    const button = el('button', 'archive-row');
    button.type = 'button';
    button.dataset.archive = issue.date;
    const label = el('span');
    label.append(document.createTextNode(issue.date.replaceAll('-', '.')), el('small', null, '科技与财经简报'));
    button.append(label, el('b', null, `${issue.editions.daily.title} ↗`));
    list.append(button);
  }
}
function graphLinks(container,title,text) {
  const matches=window.FEIFEI_GRAPH_CORE?.match(title+' '+text,2)||[];
  for(const result of matches){
    const b=el('button','graph-article-link','知识图谱 · '+result.node.label+' ↗');b.type='button';
    b.addEventListener('click',()=>window.dispatchEvent(new CustomEvent('feifei:open-graph',{detail:{id:result.node.id}})));
    container.append(b);
  }
}
function renderDigest(box, current) {
  box.append(el('p', 'muted', current.context));
  if (current.limitations) box.append(el('p', 'muted', current.limitations));
  for (const category of ['人工智能与科技', '商业与财经']) {
    const items = current.digest.filter(item => item.category === category);
    if (!items.length) continue;
    box.append(el('h3', 'digest-category', category));
    for (const item of items) {
      const article = el('article', 'story digest-item');
      article.append(el('h3', null, item.title), el('p', null, item.excerpt + (item.truncated ? '…（摘录）' : '')),
        el('p', 'digest-insight', '肥肥解读：' + item.insight),
        el('p', 'muted', (item.scope === 'international' ? '国际' : '国内') + ' · 东方财富快讯 · ' + item.publishedAt),
        sourceLink(item.url, '查看原文 ↗'));
      graphLinks(article,item.title,item.excerpt);
      appendTopicActions(article,item.title,item.excerpt);
      box.append(article);
    }
  }
}
let dailyStatus = null;
let dailyArchiveState = 'loading';
let pendingArchiveDay = '';
function paintDailyEntry() {
  const today = shanghaiToday();
  const issue = archivedIssues().find(row => row.date === today);
  const edition = issue?.editions?.daily;
  const state = dailyStatus?.date === today ? dailyStatus.phase : '';
  let label = '每日 14:00 · 北京时间';
  const notes = {collecting:'正在采集 · 请稍候',generating:'AI 正在整理 · 请稍候',retry_wait:'暂未生成 · 将自动重试',news_unavailable:'暂无可用新闻 · 将自动重试',retry_exhausted:'本期暂未发布 · 请检查接口',missing_key:'等待配置 AI 接口'};
  if (edition) label = `${today} · ${edition.digest.length ? edition.digest.length + ' 条精选' : '已发布'}`;
  else if (beijingParts().hh >= 14) {
    if (dailyArchiveState === 'loading') label = '正在读取今日简报…';
    else if (state === 'published') label = '已发布 · 正在同步正文';
    else if (notes[state]) label = notes[state];
    else if (dailyArchiveState === 'unavailable') label = '简报同步暂不可用 · 将自动重试';
    else label = '本期尚未发布 · 每日 14:00';
  }
  $$('[data-daily-entry]').forEach(node => {
    const button = node.querySelector('button');
    const text = node.querySelector('small');
    if (text) text.textContent = label;
    if (button) {button.disabled = !issue; button.dataset.archive = issue ? today : '';}
  });
  window.FEIFEI_FORUM?.refreshBriefBar();
}
// Local archive rows are merged by publication date, never overwriting newer content.
function mergeLocalArchive(rows) {
  const issues = new Map();
  for (const row of [...(window.FEIFEI_ARCHIVE || []), window.FEIFEI_BRIEF, ...(Array.isArray(rows) ? rows : [])]) {
    const accepted = acceptBrief(row);
    if (!accepted || !/^\d{4}-\d{2}-\d{2}$/.test(accepted.date) || accepted.editions.daily.status !== 'published') continue;
    const old = issues.get(accepted.date);
    if (!old || String(row.generatedAt) >= String(old.generatedAt)) issues.set(accepted.date, row);
  }
  const next = [...issues.values()].sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  if (!next.length) return;
  const changed = next.length !== (window.FEIFEI_ARCHIVE || []).length || next.some((row, i) => row.generatedAt !== window.FEIFEI_ARCHIVE?.[i]?.generatedAt);
  window.FEIFEI_ARCHIVE = next;
  window.FEIFEI_BRIEF = next[0];
  if (changed || !brief) {brief = acceptBrief(next[0]); render(); checkReminder();}
  paintDailyEntry();
  if (pendingArchiveDay && issues.has(pendingArchiveDay)) {
    const day = pendingArchiveDay;
    pendingArchiveDay = '';
    if (activeView === 'history') showArchive(day);
  }
}
window.onLocalArchive = mergeLocalArchive;
window.onNativeDailyStatus = status => {
  if (status && typeof status === "object") {dailyStatus = status; paintDailyEntry();}
};
window.onNativeArchive = (rows, synced = true) => {
  const accepted = (Array.isArray(rows) ? rows : []).filter(row => {
    const issue = acceptBrief(row);
    return issue && /^\d{4}-\d{2}-\d{2}$/.test(issue.date) && issue.editions.daily.status === 'published';
  });
  dailyArchiveState = Array.isArray(rows) && synced ? 'ready' : 'unavailable';
  mergeLocalArchive(accepted);
  paintDailyEntry();
  if (accepted.length) bridge('saveIssues', {issues: accepted});
};
async function refreshDaily() {
  if (native && location.protocol === 'file:') {bridge('archive'); return;}
  if (location.protocol === 'file:') return;
  const [archive, status] = await Promise.allSettled([
    fetch('data/archive.json', {cache:'no-store', signal:AbortSignal.timeout(20_000)}),
    fetch('data/daily-status.json', {cache:'no-store', signal:AbortSignal.timeout(10_000)})
  ]);
  if (status.status === 'fulfilled' && status.value.ok) {
    const current = await status.value.json().catch(() => null);
    if (current) dailyStatus = current;
  }
  const response = archive.status === 'fulfilled' ? archive.value : null;
  const rows = response?.ok ? await response.json().catch(() => null) : null;
  dailyArchiveState = Array.isArray(rows) && response.headers.get('x-feifei-brief-sync') !== 'unavailable'
    ? 'ready' : 'unavailable';
  if (Array.isArray(rows)) mergeLocalArchive(rows);
  paintDailyEntry();
}
function showArchive(day) {
  const issue = archivedIssues().find(row => row.date === day);
  if (!issue) return;
  if (native) { bridge('web',{view:'history',date:day}); return; }
  const current = issue.editions.daily;
  const body = el('div');
  if (current.digest.length) renderDigest(body, current);
  else if (current.markdown) renderDailyMarkdown(body, current.markdown);
  else for (const story of current.stories) {
    const article = el('article', 'story');
    article.append(el('h3', null, story.title), el('p', null, story.text),
      el('p', 'muted', `${story.publisher} · ${shownTime(story.publishedAt)}`), sourceLink(story.url, '查看原文 ↗'));
    graphLinks(article,story.title,story.text);
    appendTopicActions(article,story.title,story.text);
    body.append(article);
  }
  if (current.digest.length || current.stories.length) {
    const topicLink = el('button', 'brief-topic-control', '查看我的专题');
    topicLink.type = 'button';
    topicLink.addEventListener('click', () => {
      $('#detail-dialog').close();
      if (isDesktop) desktop(false);
      view('history');
      $('#brief-topic-edit').focus({preventScroll:true});
    });
    body.prepend(topicLink);
  }
  const discussion=window.FEIFEI_FORUM?.mountBriefDiscussion(issue.date);if(discussion)body.append(discussion);
  dialog(current.title, body, issue.date);
}
window.FEIFEI_GRAPH_CONTEXT=()=>archivedIssues().slice(0,5).flatMap(issue=>{
  const daily=issue.editions.daily;
  return [...(daily.digest||[]).map(item=>({date:issue.date,title:item.title,text:item.excerpt||''})),...(daily.stories||[]).map(item=>({date:issue.date,title:item.title,text:item.text||''}))];
});
window.addEventListener('feifei:open-graph',event=>{
  if(native)return;
  if($('#detail-dialog').open)$('#detail-dialog').close();
  if(isDesktop)desktop(false);
  window.FEIFEI_GRAPH?.setNode(event.detail?.id);view('graph');
});
window.FEIFEI_BRIEF_ACCESS={latest:()=>{const rows=archivedIssues();const today=shanghaiToday();const selected=rows.find(row=>row.date===today)||rows[0];return selected?{date:selected.date,today:selected.date===today}:null;}};
window.addEventListener('feifei:open-brief',event=>{
  const day=event.detail?.date;
  if(!archivedIssues().some(row=>row.date===day)){toast('该期简报暂未载入，请刷新后重试。');return;}
  showArchive(day);
});
window.addEventListener('feifei:open-brief-forum',event=>{
  if(native)return;
  if($('#detail-dialog').open)$('#detail-dialog').close();
  window.FEIFEI_FORUM?.setBriefDate(event.detail?.date);
  view('forum');
});
function render() {
  const current = edition();
  const note = $('#brief-note');
  if (!brief || !current) {
    $('#brief-title').textContent = '简报还在准备。';
    $('#brief-context').textContent = '';
    $('#brief-stamp').textContent = '';
    $('#paper-date').textContent = '今天';
    $('#issue-mark').replaceChildren(document.createTextNode('—'), el('small', null, '简报'));
    $('#story-count').textContent = '';
    $('#pet-title').textContent = '简报还在准备。';
    $('#pet-demo').textContent = '';
    $('#pet-caption').textContent = '肥肥财经';
    if (note) note.hidden = true;
    renderQuotes();
    renderSectors();
  } else {
    const published = current.status === 'published';
    const clock = briefClock(brief.generatedAt);
    $('#brief-title').textContent = current.title;
    $('#brief-context').textContent = current.context;
    $('#brief-stamp').textContent = published ? `${brief.date} · ${clock.slice(6)} 更新` : current.context;
    $('#paper-date').textContent = clock.slice(0, 5);
    $('#issue-mark').replaceChildren(document.createTextNode('每日'), el('small', null, '一期'));
    $('#story-count').textContent = '';
    $('#pet-title').textContent = current.title;
    $('#pet-demo').textContent = '每日一期';
    $('#pet-caption').textContent = '肥肥财经';
    if (note) note.hidden = true;
    renderQuotes();
    renderSectors();
  }
  paintFlash();
  renderLearningLead();
  renderPetMarket();
  renderArchive();
  paintDailyEntry();
  $$('[data-period]').forEach((node) => {
    const selected = node.dataset.period === period;
    node.classList.toggle('selected', selected);
    if (node.getAttribute('role') === 'tab') node.setAttribute('aria-selected', String(selected));
  });
  syncNative();
}
function renderPetAppearance(id, value) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS,'svg');
  svg.setAttribute('viewBox','0 0 2560 2040');
  svg.setAttribute('preserveAspectRatio','xMidYMid meet');
  svg.setAttribute('aria-hidden','true');
  const draw=(tag,attrs)=>{const el=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))el.setAttribute(k,String(v));svg.append(el);return el;};
  const registry = window.FEIFEI_LEARNING_CORE.petById;
  const pet = registry.get(id) || registry.get('small');
  id = pet.id;
  if (!['good','bad','uncertain'].includes(value)) value='uncertain';
  const body=id==='small'?value+'.png':pet.image;
  const artwork = draw('image',{href:'assets/pig/'+body,x:0,y:0,width:2560,height:2040});
  // Absolute URL also works for the bundled file: page in the native desktop.
  artwork.setAttribute('href',new URL('assets/pig/'+body,document.baseURI).href);
  if(id==='small'||pet.theme)return svg;
  const eyes=id==='round'?[[772,1118],[1138,1192]]:[[782,1107],[1137,1181]];
  const colors=id==='round'?['#facab5','#fcd5c4']:['#fce0d1','#fde2d4'];
  if(value==='good') {
    eyes.forEach(([x,y],i)=>{
      // Match adjacent skin while replacing only the open-eye glyph with a smile.
      draw('ellipse',{cx:x,cy:y,rx:67,ry:72,fill:colors[i]});
      draw('path',{d:`M ${x-48} ${y+17} Q ${x} ${y-71} ${x+48} ${y+17}`,fill:'none',stroke:'#38241f','stroke-width':19,'stroke-linecap':'round'});
    });
  } else if(value==='bad') {
    eyes.forEach(([x,y])=>draw('path',{d:`M ${x+26} ${y+48} Q ${x+73} ${y+111} ${x+29} ${y+119} Q ${x-10} ${y+113} ${x+26} ${y+48} Z`,fill:'#7ec5ee',stroke:'#639bbf','stroke-width':5}));
  } else {
    eyes.forEach(([x,y],i)=>draw('path',{d:`M ${x-36} ${y-83} Q ${x} ${y-106+(i?8:-8)} ${x+34} ${y-81}`,stroke:'#975a58','stroke-width':9,fill:'none','stroke-linecap':'round'}));
  }
  return svg;
}
window.FEIFEI_PET_RENDER = renderPetAppearance;
window.addEventListener('feifei:appearance-change',event=>{
  if(native)return;
  if(window.FEIFEI_LEARNING_CORE.petById.has(event.detail?.id)){selectedAppearance=event.detail.id;setMood(mood);}
});
window.onNativeAppearance = id => {
  if(native&&window.FEIFEI_LEARNING_CORE.petById.has(id)){selectedAppearance=id;setMood(mood);}
};
function setMood(value, message) {
  if (!moods[value]) return;
  mood = value;
  $$('.pig-image').forEach((img) => {
    const label = message ? `肥肥，${message}` : moods[value].alt;
    if (img.getAttribute('data-pet-style')===selectedAppearance && img.getAttribute('data-pet-mood')===value) {img.setAttribute('aria-label',label);return;}
    const picture = renderPetAppearance(selectedAppearance, value);
    picture.setAttribute('data-pet-style',selectedAppearance);
    picture.setAttribute('data-pet-mood',value);
    picture.setAttribute('class', 'pig-image');
    picture.removeAttribute('aria-hidden');
    picture.setAttribute('role','img');
    picture.setAttribute('aria-label',label);
    img.replaceWith(picture);
  });
  $$('[data-mood]').forEach((btn) => btn.classList.toggle('selected', btn.dataset.mood === value));
  if (!$('#pet-widget').classList.contains('has-pending')) {
    const speech = $('#preview-speech');
    if (speech) speech.textContent = message || moods[value].speech;
    const bubble = $('#pet-bubble');
    if (bubble) bubble.textContent = message || moods[value].speech;
  }
}
function setFloat(on) {
  prefs.float = !!on;
  persist();
}
function view(value) {
  activeView = value;
  $$('.view').forEach((node) => { node.hidden = node.id !== `view-${value}`; });
  $$('[data-view]').forEach((node) => node.classList.toggle('active', node.dataset.view === value || (value === 'graph' && node.dataset.view === 'learning' && node.classList.contains('nav-link'))));
  window.scrollTo(0, 0);
  if (value === 'today') refreshLive();
  if (value === 'reading') window.FEIFEI_CHAT?.activate();
  if (value === 'learning') window.FEIFEI_LEARN?.activate();
  if (value === 'forum') window.FEIFEI_FORUM?.activate();
  if (value === 'graph') window.FEIFEI_GRAPH?.activate();
}
window.addEventListener('feifei:open-learning', event => {
  if (native) { bridge('web', {view:'learning', lesson:event.detail?.lessonId}); return; }
  if (isDesktop) desktop(false);
  view('learning');
  if (event.detail?.lessonId) window.FEIFEI_LEARN?.openLesson(event.detail.lessonId);
});
window.addEventListener('feifei:ask-forum', event => {
  if (native) return;
  openChat();
  if (event.detail?.question) window.FEIFEI_CHAT?.ask(event.detail.question);
});
window.addEventListener('feifei:ask-lesson', event => {
  if (native || typeof event.detail?.question !== 'string') return;
  openChat();
  if (!window.FEIFEI_CHAT?.ask(event.detail.question)) toast('肥肥还在回答上一条消息，请稍后再试。');
});
function markSeen() {
  const id = dueId();
  if (!id) return;
  prefs.seen = id;
  $('#pet-widget').classList.remove('has-pending');
  persist();
}
function toggleCard(open) {
  if (!open) setPetChat(false);
  $('#pet-card').hidden = !open;
  $('#pet-bubble').hidden = open;
  if (open) {
    markSeen();
    renderPetMarket();
    refreshLive();
  }
  bridge('card', {open});
  syncNative();
  if (open && !native) requestAnimationFrame(clampPet);
}
function nudge(text) {
  const speech = $('#preview-speech');
  if (speech) speech.textContent = text;
  const bubble = $('#pet-bubble');
  if (bubble) bubble.textContent = text;
  if ((isDesktop || petMode) && $('#pet-card').hidden) {
    $('#pet-bubble').hidden = false;
    $('#pet-widget').classList.add('delivering');
    setTimeout(() => $('#pet-widget').classList.remove('delivering'), 1700);
  }
}
function checkReminder() {
  const id = dueId();
  const widget = $('#pet-widget');
  if (!id || prefs.seen === id || !prefs.notify) {
    widget.classList.remove('has-pending');
    return;
  }
  widget.classList.add('has-pending');
  if (prefs.quiet || prefs.nudged === id) return;
  prefs.nudged = id;
  savePreferences();
  period = 'daily';
  render();
  nudge('科技与财经简报已更新');
}
function clampPet() {
  if (!isDesktop || native) return;
  const widget = $('#pet-widget');
  const card = $('#pet-card');
  const cardOpen = !card.hidden;
  if (cardOpen) card.style.maxHeight = `${Math.max(120, innerHeight - 85 - widget.offsetHeight - 60 - 14)}px`;
  const petRect = widget.getBoundingClientRect();
  const content = cardOpen ? card : $('#pet-bubble');
  const contentRect = content.getBoundingClientRect();
  const minX = Math.min(petRect.left, contentRect.left);
  const maxX = Math.max(petRect.right, contentRect.right);
  const minY = Math.min(petRect.top, contentRect.top);
  const maxY = Math.max(petRect.bottom, contentRect.bottom);
  let dx = 0, dy = 0;
  if (maxX > innerWidth - 15) dx = innerWidth - 15 - maxX;
  if (minX + dx < 15) dx += 15 - (minX + dx);
  if (maxY > innerHeight - 60) dy = innerHeight - 60 - maxY;
  if (minY + dy < 85) dy += 85 - (minY + dy);
  widget.style.left = `${petRect.left + dx}px`;
  widget.style.top = `${petRect.top + dy}px`;
  widget.style.right = 'auto';
  widget.style.bottom = 'auto';
}
function desktop(on) {
  if (!on) setPetChat(false);
  isDesktop = on;
  $('#website').hidden = on;
  $('#desktop').hidden = !on;
  $('#pet-widget').hidden = !on;
  if (on) {
    toggleCard(false);
    if (prefs.position) {
      $('#pet-widget').style.left = `${prefs.position.x}px`;
      $('#pet-widget').style.top = `${prefs.position.y}px`;
      $('#pet-widget').style.right = 'auto';
      $('#pet-widget').style.bottom = 'auto';
    }
    requestAnimationFrame(clampPet);
  }
}
function resetPet() {
  prefs.size = 100;
  prefs.cardHeight = 460;
  delete prefs.position;
  $('#pet-widget').style.left = '';
  $('#pet-widget').style.top = '';
  $('#pet-widget').style.right = '';
  $('#pet-widget').style.bottom = '';
  persist();
  bridge('reset');
  toast('已恢复肥肥的默认位置与大小。');
}
window.onLoginResult = (ok, on) => {
  const box = $('#pet-login');
  if (box) box.checked = !!ok && !!on;
  if (!ok) toast('开机启动没有打开。可以在系统设置的登录项里允许肥肥。');
};

document.addEventListener('click', (e) => {
  const sectorLink = e.target.closest('a[href="#sectors"]');
  if (sectorLink) view('today');
  const btn = e.target.closest('button');
  if (!btn) return;
  if (btn.id === 'refresh-quotes') refreshLive();
  if (btn.hasAttribute('data-market-reading')) openChat();
  if (btn.dataset.chatNews !== undefined) chatAboutFlash(Number(btn.dataset.chatNews));
  if (btn.dataset.mood) setMood(btn.dataset.mood);
  if (btn.dataset.period) { period = btn.dataset.period; render(); }
  if (btn.dataset.view) view(btn.dataset.view);
  if (btn.dataset.pick) selectIndex(btn.dataset.pick);
  if (btn.dataset.archive) showArchive(btn.dataset.archive);
  if (btn.dataset.followBriefTopic) changeBriefTopic(btn.dataset.followBriefTopic);
  if (btn.dataset.briefTopicFilter) {
    const id = btn.dataset.briefTopicFilter;
    topicFilter = id;
    topicLimit = BRIEF_TOPIC_PAGE_SIZE;
    renderBriefTopicResults(archivedIssues());
    $(`[data-brief-topic-filter="${id}"]`)?.focus({preventScroll:true});
  }
  if (btn.dataset.source !== undefined) showFlash(Number(btn.dataset.source));
  if (btn.dataset.quote) showQuote(btn.dataset.quote);
  if (btn.dataset.sector) {
    const id = btn.dataset.sector;
    prefs.sectors = prefs.sectors.includes(id) ? prefs.sectors.filter((item) => item !== id) : prefs.sectors.concat(id);
    persist();
    renderSectors();
    refreshLive();
  }
  if (btn.dataset.sectorQuote) showSector(btn.dataset.sectorQuote);
  if (btn.id === 'pet-settings-toggle') {
    const panel = $('#pet-settings');
    panel.hidden = !panel.hidden;
    btn.textContent = panel.hidden ? '桌宠设置' : '收起设置';
    syncNative();
  }
});
document.querySelector('.index-row')?.addEventListener('keydown', (event) => {
  const hit = event.target.closest('[data-pick]');
  if (!hit || event.altKey || event.ctrlKey || event.metaKey) return;
  const hits = [...document.querySelectorAll('.index-hit[data-pick]')];
  const at = hits.indexOf(hit);
  let next;
  if (['ArrowRight', 'ArrowDown'].includes(event.key)) next = (at + 1) % hits.length;
  if (['ArrowLeft', 'ArrowUp'].includes(event.key)) next = (at - 1 + hits.length) % hits.length;
  if (event.key === 'Home') next = 0;
  if (event.key === 'End') next = hits.length - 1;
  if (next == null) return;
  event.preventDefault();
  selectIndex(hits[next].dataset.pick);
  hits[next].focus({preventScroll:true});
  hits[next].scrollIntoView({block:'nearest', inline:'nearest', behavior:'auto'});
});
document.addEventListener('change', (e) => {
  const clock = e.target.dataset && e.target.dataset.clock;
  if (clock === 'dailyAt') {
    if (clockMinutes(e.target.value) == null) {
      e.target.value = prefs.dailyAt;
      return;
    }
    prefs.dailyAt = e.target.value;
    persist();
    checkReminder();
    return;
  }
  const key = e.target.dataset && e.target.dataset.pref;
  if (!key || e.target.type !== 'checkbox') return;
  if (key === 'login') { bridge('login', {on: e.target.checked}); return; }
  prefs[key] = e.target.checked;
  persist();
  if (key === 'quiet' || key === 'notify') checkReminder();
});
document.addEventListener('input', (e) => {
  if (!e.target.dataset || e.target.dataset.pref !== 'size') return;
  prefs.size = Number(e.target.value);
  persist();
});
$('#source-policy').onclick = () => dialog('来源说明', '<p>每条消息标注发布机构、时间与原文。外文保留原文。</p><p>指数来自交易所，标注更新时间。打开后按交易所快照刷新。</p>', '来源');
$('#brief-topic-edit').addEventListener('click', event => {
  const picker = $('#brief-topic-picker');
  picker.hidden = !picker.hidden;
  event.currentTarget.setAttribute('aria-expanded', String(!picker.hidden));
  event.currentTarget.textContent = picker.hidden ? '管理关注' : '收起主题';
});
$('#brief-topic-more').addEventListener('click', () => {
  const previousCount = $('#brief-topic-results').childElementCount;
  topicLimit += BRIEF_TOPIC_PAGE_SIZE;
  renderBriefTopicResults(archivedIssues());
  $('#brief-topic-results').children[previousCount]?.querySelector('a')?.focus();
});
window.addEventListener('storage', event => {
  if (event.key !== BRIEF_TOPIC_KEY) return;
  followedBriefTopics = readBriefTopics();
  $$('[data-follow-brief-topic]').forEach(updateTopicButton);
  renderBriefTopicResults(archivedIssues());
});
$('#close-dialog').onclick = $('#dialog-done').onclick = () => $('#detail-dialog').close();
$('#detail-dialog').addEventListener('click', (e) => {
  if (e.target === $('#detail-dialog')) {
    const rect = e.target.getBoundingClientRect();
    if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) e.target.close();
  }
});
$('#enter-desktop').onclick = () => desktop(true);
$('#leave-desktop').onclick = () => desktop(false);
const previewPig = $('#preview-pig');
if (previewPig) previewPig.onclick = () => { desktop(true); toggleCard(true); };
$('#close-card').onclick = () => toggleCard(false);
if (native) $('#chat-input').addEventListener('pointerdown', () => bridge('chatFocus'));
$('#pet-chat-back').onclick = () => {
  setPetChat(false);
  $('#pet-card [data-lead-action]').focus({preventScroll:true});
};
$('#pet-chat-web').onclick = () => {
  if (native) bridge('web', {view:'reading'});
  else {
    desktop(false);
    view('reading');
  }
};
$('#pet-full').onclick = () => { if (native) { bridge('web', {period}); return; } desktop(false); view('today'); };
const demoUpdate = $('#demo-update');
if (demoUpdate) demoUpdate.onclick = () => {
  if (prefs.quiet || !prefs.notify) { toast('已保持安静：你仍可以点击肥肥主动查看。'); return; }
  desktop(true);
  nudge('简报已更新');
};
$('#reset-pet').onclick = resetPet;
$('#pet-reset').onclick = resetPet;
let cardDrag = null;
const resizeHandle = $('#pet-card-resize');
resizeHandle.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  e.preventDefault();
  cardDrag = {id: e.pointerId, y: e.clientY, height: $('#pet-card').getBoundingClientRect().height};
  resizeHandle.setPointerCapture(e.pointerId);
  if (native) bridge('cardResizeStart');
});
resizeHandle.addEventListener('pointermove', e => {
  if (!cardDrag || cardDrag.id !== e.pointerId) return;
  if (native) bridge('cardResizeMove');
  else setPetCardHeight(cardDrag.height + cardDrag.y - e.clientY);
});
function finishCardDrag(e) {
  if (!cardDrag || cardDrag.id !== e.pointerId) return;
  cardDrag = null;
  if (native) bridge('cardResizeEnd');
  else savePreferences();
}
resizeHandle.addEventListener('pointerup', finishCardDrag);
resizeHandle.addEventListener('pointercancel', finishCardDrag);
resizeHandle.addEventListener('lostpointercapture', finishCardDrag);
resizeHandle.addEventListener('keydown', e => {
  if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return;
  e.preventDefault();
  setPetCardHeight($('#pet-card').getBoundingClientRect().height + (e.key === 'ArrowUp' ? 32 : -32), true);
});
let drag = null;
const pig = $('#floating-pig');
pig.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  const rect = $('#pet-widget').getBoundingClientRect();
  drag = {x: e.clientX, y: e.clientY, left: rect.left, top: rect.top, moved: false};
  pig.setPointerCapture(e.pointerId);
  bridge('dragStart');
});
pig.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (Math.hypot(dx, dy) > 5) drag.moved = true;
  if (!drag.moved) return;
  if (native) { bridge('dragMove'); return; }
  const widget = $('#pet-widget');
  widget.style.left = `${drag.left + dx}px`;
  widget.style.top = `${drag.top + dy}px`;
  widget.style.right = 'auto';
  widget.style.bottom = 'auto';
  clampPet();
});
pig.addEventListener('pointerup', () => {
  if (!drag) return;
  if (!drag.moved) toggleCard($('#pet-card').hidden);
  else if (!native) {
    const rect = $('#pet-widget').getBoundingClientRect();
    prefs.position = {x: rect.left, y: rect.top};
    persist();
  }
  drag = null;
  bridge('dragEnd');
});
pig.addEventListener('pointercancel', () => { drag = null; bridge('dragEnd'); });
// Assistive technology may activate a button with click rather than pointer events.
pig.addEventListener('click', (e) => { if (e.detail === 0 && !drag) toggleCard($('#pet-card').hidden); });
pig.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleCard($('#pet-card').hidden); }
});
window.addEventListener('resize', clampPet);
// The mobile keyboard shrinks the visual viewport on Safari.
if (!native && window.visualViewport) {
  const visualViewport = window.visualViewport;
  const updateMobileViewport = () => {
    document.documentElement.style.setProperty('--feifei-visible-height', Math.round(visualViewport.height) + 'px');
    document.body.classList.toggle('mobile-keyboard', window.innerHeight - visualViewport.height > 120);
  };
  visualViewport.addEventListener('resize', updateMobileViewport);
  updateMobileViewport();
}
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if ($('#detail-dialog').open) return;
  if (!$('#pet-card').hidden) toggleCard(false);
  else if (isDesktop && !native) desktop(false);
});
function beijingParts(now = new Date()) {
  const shifted = new Date(now.getTime() + 8 * 3600000);
  return {
    y: shifted.getUTCFullYear(),
    m: shifted.getUTCMonth() + 1,
    d: shifted.getUTCDate(),
    hh: shifted.getUTCHours(),
    mm: shifted.getUTCMinutes(),
    weekday: shifted.getUTCDay()
  };
}
function sessionLabel(asOf) {
  const bj = beijingParts();
  const today = `${bj.y}-${String(bj.m).padStart(2, '0')}-${String(bj.d).padStart(2, '0')}`;
  if (String(asOf).slice(0, 10) !== today) return '历史快照';
  return Number(String(asOf).slice(11, 13)) < 15 ? '交易时段快照' : '15:00 后快照';
}
function snapUrl(channel, code) {
  return `https://yunhq.sse.com.cn:32042/v1/${channel}/snap/${code}`;
}
function parseSnap(text, expect, channel, code) {
  const found = String(text).match(/"snap"\s*:\s*\[\s*"([^"]+)"\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
  const dated = String(text).match(/"date"\s*:\s*(20\d{6})/);
  const timed = String(text).match(/"time"\s*:\s*(\d{1,6})/);
  if (!found || !dated || !timed || found[1] !== expect) return null;
  const clock = Number(timed[1]);
  const hh = Math.floor(clock / 10000);
  const mm = Math.floor(clock / 100) % 100;
  const ss = clock % 100;
  if (hh > 23 || mm > 59 || ss > 59) return null;
  const day = dated[1];
  const asOf = `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)} ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  const quote = {
    name: found[1],
    code,
    last: found[6],
    prevClose: found[2],
    change: found[7],
    changePercent: found[8],
    asOf,
    session: sessionLabel(asOf),
    sourceName: '上海证券交易所行情接口',
    sourceUrl: snapUrl(channel, code)
  };
  const high = finite(found[4]);
  const low = finite(found[5]);
  const last = finite(quote.last);
  if (high == null || low == null || last == null || high < low || last > high + 0.05 || last < low - 0.05) return null;
  return validQuote(quote) ? quote : null;
}
function upsertIndex(quote) {
  liveByName.set(quote.name, quote);
  if (!brief) return;
  const index = brief.quotes.findIndex((item) => item.name === quote.name);
  if (index >= 0) brief.quotes[index] = quote;
  else brief.quotes.push(quote);
}
function upsertSector(id, quote) {
  const item = sectors.find((row) => row.id === id);
  if (!item) return;
  Object.assign(item, quote, {id: item.id, label: item.label});
}
function sectorFeed(item) {
  const match = String(item.sourceUrl || '').match(/\/v1\/(sh1|sz1|csi)\/snap\/(\d+)$/);
  if (!match || match[2] !== item.code) return null;
  return {id: item.id, name: item.name, channel: match[1], code: item.code};
}

let nextMarketCloseCheck = 0;
const closingSectors = new Map();
let attemptedHistoricalClose;
async function refreshMarketClose() {
  const card = $('#market-close');
  if (!card || native || location.protocol === 'file:' || Date.now() < nextMarketCloseCheck) return;
  nextMarketCloseCheck = Date.now() + 5 * 60_000;
  try {
    const response = await fetch('/api/market-close', {signal: AbortSignal.timeout(9000)});
    if (!response.ok) return;
    const {date, breadth} = await response.json();
    if (!date) return;
    card.hidden = false;
    $('#market-close-title').textContent = `${date} A 股收盘`;
    const explain = $('#market-close-explain');
    explain.hidden = !breadth;
    explain.onclick = () => {
      openChat();
      if (!window.FEIFEI_CHAT?.explainClose(date)) toast('肥肥还在回答上一条消息，请稍后再试。');
    };
    $('#market-close-breadth').textContent = breadth
      ? `上涨 ${breadth.up.toLocaleString()} 家 · 下跌 ${breadth.down.toLocaleString()} 家 · 平盘 ${breadth.flat.toLocaleString()} 家（有成交的 A 股 · Tushare）`
      : '涨跌家数暂未取得。';
    const sectorLine = $('#market-close-sectors');
    if (card.dataset.date !== date) {
      card.dataset.date = date;
      sectorLine.textContent = '主题板块的同日收盘行情正在读取。';
    }
    const historical = sessionLabel(date + ' 15:00') === '历史快照';
    const fetchSnapshots = !historical || attemptedHistoricalClose !== date;
    if (historical) attemptedHistoricalClose = date;
    const isClose = quote => quote?.asOf.slice(0, 10) === date && quote.asOf.slice(11, 16) >= '15:00';
    const records = await Promise.all(sectors.map(async item => {
      if (isClose(item)) return item;
      const saved = closingSectors.get(item.id);
      if (isClose(saved)) return saved;
      const feed = sectorFeed(item);
      if (!feed || !fetchSnapshots) return null;
      try {
        const snap = await fetch(`/api/snap?channel=${feed.channel}&code=${feed.code}`, {signal: AbortSignal.timeout(8000)});
        if (!snap.ok) return null;
        const quote = parseSnap(await snap.text(), feed.name, feed.channel, feed.code);
        if (isClose(quote)) {
          const record = {...quote, label: item.label};
          closingSectors.set(item.id, record);
          return record;
        }
      } catch {}
      return null;
    }));
    const ranked = records.filter(Boolean).sort((a, b) => b.changePercent - a.changePercent);
    sectorLine.textContent = ranked.length
      ? '主题板块（交易所快照） · ' + ranked.map(quote => `${quote.label} ${Number(quote.changePercent) > 0 ? '+' : ''}${Number(quote.changePercent).toFixed(2)}%`).join(' · ') +
        (ranked.length < sectors.length ? `（${sectors.length - ranked.length} 项待更新）` : '')
      : '暂未取得主题板块的同日收盘行情。';
  } catch {
    if (card.hidden) return;
    $('#market-close-explain').hidden = true;
    $('#market-close-breadth').textContent = '收盘数据暂不可用。';
    $('#market-close-sectors').textContent = '';
  }
}

function wantedFeeds() {
  const rows = INDEX_FEED.map((item) => ({...item, kind: 'index'}));
  sectors.filter((item) => prefs.sectors.includes(item.id)).forEach((item) => {
    const feed = sectorFeed(item);
    if (feed) rows.push({...feed, kind: 'sector'});
  });
  return rows;
}
function paintLive() {
  const rows = QUOTE_NAMES.map((name) => shownIndex(name)).filter(validQuote);
  const asOf = rows.map((quote) => quote.asOf).sort()[0];
  const node = $('#quote-live');
  if (node) node.textContent = asOf ? `${asOf} · ${sessionLabel(asOf)}` : '等待交易所';
  const note = $('#quote-note');
  const refresh = $('#refresh-quotes');
  if (refresh) {
    refresh.disabled = liveLoading;
    refresh.textContent = liveLoading ? '正在刷新…' : '刷新行情';
  }
  if (!note) return;
  if (liveLoading) {
    note.textContent = '正在读取最新行情，当前显示已有快照。';
  } else if (liveFailures) {
    note.textContent = '部分行情未能更新，保留上次快照；稍后自动重试，也可点击刷新行情。';
  } else if (liveCacheHits) {
    note.textContent = '实时行情暂未连通，显示最近一次有效行情缓存；时间以各指数标注为准。';
  } else if (liveCheckedAt) {
    const checked = new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai', hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit'
    }).format(liveCheckedAt);
    const historical = rows.some(quote => sessionLabel(quote.asOf) === '历史快照');
    note.textContent = `上次检查 ${checked}（北京时间） · ${historical ? '交易所尚未提供今日快照，显示历史数据。' : '行情时间以交易所返回为准。'}`;
  } else {
    note.textContent = '尚未取得最新行情，当前为保存的快照。';
  }
}
function applyMarketMood() {
  const rows = QUOTE_NAMES.map(shownIndex).map(quote => validQuote(quote) ? quote : null);
  const word = $('#temp-word');
  const detail = $('#temp-detail');
  const issue = snapshotIssue(rows);
  const {mood: tone, label} = issue ? {mood: 'uncertain', label: '—'} : marketMood(rows);
  const heroPig = $('.today-learning-lead .learning-lead-art img');
  if (heroPig) {
    if (heroPig.dataset.marketMood !== tone) {
      heroPig.src = `assets/pig/${tone}.png?v=tone-20261128`;
      heroPig.dataset.marketMood = tone;
    }
    heroPig.alt = issue ? '肥肥，行情待更新' : moods[tone].alt;
  }
  if (issue) {
    if (word) { word.textContent = '—'; word.className = ''; }
    if (detail) detail.textContent = issue;
    setMood('uncertain', '行情待更新');
    return;
  }
  if (word) { word.textContent = label; word.className = tone; }
  if (detail) {
    detail.textContent = rows.map((quote) => {
      const short = {上证指数: '上证', 深证成指: '深成', 创业板指: '创业'}[quote.name] || quote.name;
      const pct = finite(quote.changePercent);
      return `${short} ${pct > 0 ? '+' : ''}${quote.changePercent}%`;
    }).join('  ');
  }
  setMood(tone);
}
function takeSnap(job, text) {
  const quote = parseSnap(text, job.name, job.channel, job.code);
  if (!quote) return false;
  const previous = job.kind === 'sector' ? sectors.find(item => item.id === job.id) : shownIndex(job.name);
  // 慢请求、上游缓存不能覆盖更新的一笔。
  if (previous && previous.asOf > quote.asOf) return false;
  if (job.kind === 'sector') upsertSector(job.id, quote);
  else upsertIndex(quote);
  return true;
}
let liveWait = null;
let liveLoading = false;
let liveFailures = 0;
let liveCacheHits = 0;
let liveCheckedAt = null;
let liveRequest = null;
function finishLive() {
  renderQuotes();
  renderSectors();
  renderPetMarket();
  applyMarketMood();
  paintLive();
  if (!$('#view-today')?.hidden) void refreshMarketClose();
  if (!$('#pet-card').hidden) syncNative();
  if (liveWait) { liveWait(); liveWait = null; }
}
async function pullHttp() {
  liveLoading = true;
  paintLive();
  const results = await Promise.all(wantedFeeds().map(async (job) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(`/api/snap?channel=${job.channel}&code=${job.code}&_=${Date.now()}`, {
        cache: 'no-store', signal: controller.signal
      });
      if (!res.ok) return false;
      return takeSnap(job, await res.text()) ? (res.headers.get('x-feifei-cache') === '1' ? 'cache' : 'live') : false;
    } catch {
      return false;
    } finally {
      clearTimeout(timeout);
    }
  }));
  liveFailures = results.filter(ok => !ok).length;
  liveCacheHits = results.filter(result => result === 'cache').length;
  liveCheckedAt = new Date();
  liveLoading = false;
  finishLive();
}
window.onLiveQuotes = (rows) => {
  const feeds = wantedFeeds(), results = new Map();
  (Array.isArray(rows) ? rows : []).forEach((row) => {
    const job = feeds.find((item) => item.code === row.code);
    if (!job || typeof row.body !== 'string') return;
    const quote = parseSnap(row.body, job.name, job.channel, job.code);
    if (!quote || !takeSnap(job, row.body)) return;
    results.set(job.code, row.cached === '1' ? 'cache' : 'live');
    if (native && !row.local) bridge('saveQuote', {code: job.code, asOf: quote.asOf, body: row.body});
  });
  liveFailures = feeds.filter(job => !results.has(job.code)).length;
  liveCacheHits = [...results.values()].filter(result => result === 'cache').length;
  liveCheckedAt = new Date();
  liveLoading = false;
  finishLive();
};
function refreshLive() {
  if (native) {
    if (liveWait) return;
    liveWait = () => {};
    liveLoading = true;
    paintLive();
    bridge('quotes', {codes: wantedFeeds().map((item) => item.code)});
    setTimeout(() => {
      if (liveWait) {
        liveLoading = false;
        liveFailures = wantedFeeds().length;
        finishLive();
      }
    }, 14000);
    return;
  }
  if (!liveRequest) liveRequest = pullHttp().finally(() => { liveRequest = null; });
  return liveRequest;
}
function pollDelay() {
  const bj = beijingParts();
  const minutes = bj.hh * 60 + bj.mm;
  const trading = bj.weekday >= 1 && bj.weekday <= 5 && minutes >= 9 * 60 + 15 && minutes <= 15 * 60 + 5;
  return trading ? 15000 : 60000;
}
async function scheduleLive() {
  if (!document.hidden) await refreshLive();
  setTimeout(scheduleLive, pollDelay());
}
// 后台标签页的计时器会被浏览器延后，恢复可见时主动刷新。
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refreshLive();
});
window.addEventListener('pageshow', () => refreshLive());
window.addEventListener('online', () => refreshLive());
window.addEventListener('focus', () => {
  if (!document.hidden && (!liveCheckedAt || Date.now() - liveCheckedAt.getTime() > 5000)) refreshLive();
});

if (location.protocol === 'file:') $$('.download').forEach((link) => { link.hidden = true; });
if (petMode) {
  document.body.classList.add('native');
  $('#website').hidden = true;
  $('#desktop').hidden = true;
  $('#pet-widget').hidden = false;
  isDesktop = true;
}
brief = acceptBrief(window.FEIFEI_BRIEF);
if (native && location.protocol === 'file:') {
  savePreferences();
  const issues = [...(window.FEIFEI_ARCHIVE || []), window.FEIFEI_BRIEF].filter(row => acceptBrief(row)?.editions?.daily?.status === 'published');
  if (issues.length) bridge('saveIssues', {issues});
}
loadSectors();
applyPrefs();
render();
const entryView = new URLSearchParams(location.search).get('view');
if (['history', 'settings', 'reading', 'learning', 'forum','graph'].includes(entryView) && !petMode) view(entryView);
if (entryView === 'history' && !petMode) {
  const day = new URLSearchParams(location.search).get('date');
  if (/^\d{4}-\d{2}-\d{2}$/.test(day || '')) {
    if (archivedIssues().some(row => row.date === day)) showArchive(day);
    else pendingArchiveDay = day;
  }
}
if (entryView === 'learning' && !petMode) {
  const lessonId = new URLSearchParams(location.search).get('lesson');
  if (lessonId) window.FEIFEI_LEARN?.openLesson(lessonId);
}
if (!petMode && new URLSearchParams(location.search).has('desktop')) desktop(true);
loadFlash();
applyMarketMood();
paintLive();
checkReminder();
setInterval(checkReminder, 20000);
refreshDaily();
setInterval(refreshDaily, 60000);
scheduleLive();

function selectIndex(name) {
  if (name === focusIndex) return;
  const update = () => { focusIndex = name; };
  if (window.FEIFEI_MOTION) window.FEIFEI_MOTION.selectIndex(name, update);
  else {
    update();
    renderQuotes();
    renderSectors();
  }
}
