import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {handleDevRequest} from '../scripts/dev-server.mjs';
import '../learning-data.js';
import '../learning-core.js';

const {chapters, lessons} = globalThis.FEIFEI_LEARNING_DATA;
const core = globalThis.FEIFEI_LEARNING_CORE;
const stateAt = count => ({completed: lessons.slice(0, count).map(lesson => lesson.id)});

test('首屏优先选择有来源、日期有效且能匹配微课的新闻', () => {
  const news = (title, day, url = 'https://finance.eastmoney.com/a/1234.html', summary = '') =>
    ({title, published_at:day + ' 10:00:00', url, summary});
  const older = news('今日公布实际 GDP', '2026-12-07');
  const informative = news('美联储公布新决定', '2026-12-08', 'https://finance.eastmoney.com/a/5678.html', '政策会议宣布降息。');
  const noConcept = news('组织者预计纪念活动早于预期结束', '2026-12-08');
  const noLink = news('上证指数上涨', '2026-12-08', '');
  const future = news('美联储公布加息决定', '2026-12-09');
  const picked = core.pickStoryForLearning([older, future, noConcept, noLink, informative], '2026-12-08');
  assert.equal(picked.lesson.id, 'interest');
  assert.equal(picked.story, informative);
  assert.equal(core.pickStoryForLearning([older, noConcept], '2026-12-08').story, older);
  assert.equal(core.pickStoryForLearning([noLink, noConcept, future], '2026-12-08'), null);
});

test('30 节知识点分为五章，每课都有例子、练习、解释和真实格式的参考链接', () => {
  assert.equal(chapters.length, 5);
  assert.equal(lessons.length, 30);
  assert.equal(new Set(lessons.map(lesson => lesson.id)).size, 30);
  for (const chapter of chapters) assert.equal(chapter.lessons.length, 6);
  for (const lesson of lessons) {
    assert.ok(lesson.intro.length > 15, lesson.id);
    assert.ok(lesson.points.length >= 3, lesson.id);
    assert.ok(lesson.example && lesson.takeaway && lesson.quiz.explanation);
    assert.equal(lesson.quiz.options.length, 3);
    assert.equal(new Set(lesson.quiz.options).size, 3);
    assert.ok(Number.isInteger(lesson.quiz.correct) && lesson.quiz.correct >= 0 && lesson.quiz.correct < 3);
    assert.ok(lesson.refs.length > 0);
    assert.ok(lesson.practice && lesson.duration>=5);
    assert.equal(lesson.questions.length,3);
    for(const question of lesson.questions){
      assert.ok(question.id&&question.prompt&&question.explanation);
      assert.equal(question.options.length,3);
      assert.equal(new Set(question.options).size,3);
      assert.ok(Number.isInteger(question.correct)&&question.correct>=0&&question.correct<3);
    }
    for(const video of lesson.videos)assert.equal(new URL(video.url).protocol,'https:');
    for (const ref of lesson.refs) assert.equal(new URL(ref.url).protocol, 'https:');
  }
  assert.equal(core.byId.get('change').quiz.options[core.byId.get('change').quiz.correct], '10%');
  assert.equal(core.byId.get('volume').quiz.options[core.byId.get('volume').quiz.correct], '800元');
  assert.equal(core.byId.get('pe').quiz.options[core.byId.get('pe').quiz.correct], '10倍');
});

test('答错不扣除金币也不奖励，首次答对只获得一枚金币，复习不重复奖励', () => {
  const stock = core.byId.get('stock');
  const answers = stock.questions.map(q=>q.correct);
  assert.equal(core.answer(null,stock.id,[answers[0]]).status,'invalid');
  const wrong = core.answer(null,stock.id,[0,...answers.slice(1)]);
  assert.equal(wrong.status, 'incorrect');
  assert.equal(core.growth(wrong.state).coins, 0);
  const correct = core.answer(wrong.state, stock.id, answers);
  assert.equal(correct.awarded, true);
  assert.equal(core.growth(correct.state).coins, 1);
  const review = core.answer(correct.state, stock.id, answers);
  assert.equal(review.status, 'review');
  assert.equal(review.awarded, false);
  assert.equal(core.growth(review.state).coins, 1);
  assert.equal(core.answer(review.state, 'unknown', 0).status, 'invalid');
  assert.equal(core.answer(review.state, stock.id, 9).status, 'invalid');
});

test('金币按完成课程推导，三个成长阶段与连续体型变化正确', () => {
  assert.equal(core.growth(stateAt(0)).stage.name, '小小猪');
  assert.equal(core.growth(stateAt(4)).stage.name, '小小猪');
  assert.equal(core.growth(stateAt(5)).stage.name, '圆滚滚猪');
  assert.equal(core.growth(stateAt(9)).stage.name, '圆滚滚猪');
  assert.equal(core.growth(stateAt(10)).stage.name, '大肥猪');
  assert.equal(core.growth(stateAt(30)).graduated, true);
  assert.equal(core.growth(stateAt(30)).remaining, 0);
  for (let i = 0; i < 30; i++) assert.ok(core.growth(stateAt(i+1)).scale > core.growth(stateAt(i)).scale);
  assert.deepEqual(core.normalizeState({completed: ['stock', 'stock', 'fake'], coins: 999, lastLesson: 'fake'}), {version: 1, completed: ['stock'], lastLesson: null});
});

test('全部完成可毕业，下一课跳过已完成内容，跨标签进度可合并', () => {
  let state = core.normalizeState(null);
  for (const lesson of lessons) state = core.answer(state, lesson.id, lesson.questions.map(q=>q.correct)).state;
  assert.equal(core.growth(state).coins, 30);
  assert.equal(core.nextLesson(state), null);
  assert.equal(core.nextLesson({completed: ['stock']}, 'stock').id, 'index');
  assert.deepEqual(core.mergeStates({completed:['stock']}, {completed:['pmi','stock']}).completed, ['stock','pmi']);
  assert.equal(core.related('这条新闻提到了居民消费价格指数CPI。')[0].id, 'cpi');
  assert.ok(core.related('上证指数与成交量是什么？').some(lesson => lesson.id === 'volume'));
});

test('本地预览提供学习页面及全部前端资源，根目录和 public 保持一致', async () => {
  const request = file => handleDevRequest(new Request(`http://127.0.0.1:8765/${file}`), '');
  const page = await (await request('app?view=learning')).text();
  assert.match(page, /data-view="learning">养肥肥/);
  assert.match(page, /id="learn-coin-symbol"/);
  assert.match(page, /id="learn-quiz-options"/);
  for (const file of ['learning-data.js','learning-core.js','learning.js','learning.css','app.html','app.js','chat.js']) {
    assert.equal(await readFile(new URL(`../${file}`, import.meta.url), 'utf8'), await readFile(new URL(`../public/${file}`, import.meta.url), 'utf8'));
    const response = await request(file);
    assert.equal(response.status, 200, file);
  }
});

test('衣柜解锁由真实已完成课程决定，预览数量与伪造金币不计入',()=>{
  assert.equal(core.canChoosePet(stateAt(0),'small'),true);
  assert.equal(core.canChoosePet(stateAt(4),'round'),false);
  assert.equal(core.canChoosePet(stateAt(5),'round'),true);
  assert.equal(core.canChoosePet(stateAt(9),'large'),false);
  assert.equal(core.canChoosePet(stateAt(10),'large'),true);
  assert.equal(core.canChoosePet({completed:[],coins:999},'large'),false);
  assert.equal(core.canChoosePet(stateAt(15),'unknown'),false);
});

test('V2 的 15 个课程 ID 及已获金币完整保留，新题有稳定且唯一的标识',()=>{
  const original=['stock','index','etf','change','volume','candle','interest','cpi','pmi','profit','statements','pe','risk','diversify','verify'];
  const state=core.normalizeState({completed:original,lastLesson:'verify'});
  assert.deepEqual(state.completed,original);
  assert.equal(core.growth(state).coins,15);
  assert.equal(core.growth(state).graduated,false);
  assert.equal(core.growth(state).total,30);
  const ids=lessons.flatMap(l=>l.questions.map(q=>q.id));
  assert.equal(ids.length,90);
  assert.equal(new Set(ids).size,90);
});
