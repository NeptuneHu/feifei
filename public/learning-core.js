/* Pure learning/reward rules, shared by the UI and regression tests. */
(() => {
  const {lessons} = globalThis.FEIFEI_LEARNING_DATA;
  const STORAGE_KEY = 'feifei-learning-v1';
  const total = lessons.length;
  const byId = new Map(lessons.map(lesson => [lesson.id, lesson]));
  const stages = [
    {min: 0, name: '小小猪', caption: '刚刚出生的财经小猪', scale: 0.86, round: 1},
    {min: 5, name: '圆滚滚猪', caption: '吃到知识，已经圆了一点', scale: 1.03, round: 1.07},
    {min: 10, name: '大肥猪', caption: '越来越懂财经的大肥猪', scale: 1.16, round: 1.14}
  ];
  const petStyles = [
    ...['small','round','large'].map((id,index) => ({id,name:stages[index].name,min:stages[index].min,image:'growth-'+id+'.png'})),
    {id:'flower',name:'花环猪',min:0,image:'costume-flower.png',theme:true},
    {id:'orange',name:'橘子猪',min:5,image:'costume-orange.png',theme:true},
    {id:'lion',name:'狮子猪',min:10,image:'costume-lion.png',theme:true}
  ];
  const petById = new Map(petStyles.map(pet => [pet.id,pet]));
  function canChoosePet(state, id) {
    const pet = petById.get(id);
    return !!pet && normalizeState(state).completed.length >= pet.min;
  }
  function normalizeState(value) {
    const completed = Array.isArray(value?.completed) ? [...new Set(value.completed.filter(id => byId.has(id)))] : [];
    return {version: 1, completed, lastLesson: byId.has(value?.lastLesson) ? value.lastLesson : null};
  }
  function mergeStates(a, b) {
    const left = normalizeState(a), right = normalizeState(b);
    return normalizeState({completed: [...left.completed, ...right.completed], lastLesson: right.lastLesson || left.lastLesson});
  }
  function growth(state) {
    const coins = normalizeState(state).completed.length;
    let stageIndex = 0;
    for (let i = 1; i < stages.length; i++) if (coins >= stages[i].min) stageIndex = i;
    const stage = stages[stageIndex];
    const nextStage = stages[stageIndex + 1] || null;
    const goal = nextStage?.min ?? total;
    const progress = Math.min(1, (coins - stage.min) / Math.max(1, goal - stage.min));
    const nextScale = nextStage?.scale || 1.23;
    const nextRound = nextStage?.round || 1.18;
    return {coins, total, stageIndex, stage, nextStage, remaining: Math.max(0, goal - coins), goal,
      progress, scale: stage.scale + (nextScale - stage.scale) * progress, round: stage.round + (nextRound - stage.round) * progress,
      graduated: coins === total};
  }
  function answer(state, lessonId, choices) {
    const current = normalizeState(state);
    const lesson = byId.get(lessonId);
    if (!lesson || !Array.isArray(choices) || choices.length !== lesson.questions.length ||
        choices.some((choice,i)=>!Number.isInteger(choice)||choice<0||choice>=lesson.questions[i].options.length)) return {state: current, status: 'invalid', awarded: false};
    if (choices.some((choice,i)=>choice!==lesson.questions[i].correct)) return {state: current, status: 'incorrect', awarded: false};
    if (current.completed.includes(lessonId)) return {state: {...current, lastLesson: lessonId}, status: 'review', awarded: false};
    return {state: {...current, completed: [...current.completed, lessonId], lastLesson: lessonId}, status: 'correct', awarded: true};
  }
  function nextLesson(state, afterId = null) {
    const completed = new Set(normalizeState(state).completed);
    const start = Math.max(0, lessons.findIndex(lesson => lesson.id === afterId) + 1);
    const ordered = [...lessons.slice(start), ...lessons.slice(0, start)];
    return ordered.find(lesson => !completed.has(lesson.id)) || null;
  }
  function related(text, max = 2) {
    const normalized = String(text || '').toLowerCase();
    const ranked = lessons.map(lesson => ({lesson, score: lesson.keywords.reduce((score, keyword) => normalized.includes(keyword.toLowerCase()) ? score + Math.min(8, keyword.length) : score, 0)}));
    return ranked.filter(row => row.score > 0).sort((a,b) => b.score - a.score).slice(0,max).map(row => row.lesson);
  }
  function pickStoryForLearning(stories, today) {
    const financeContext = /A股|股市|股票|股价|股指|股份|证券|指数|上证|深证|创业板|港股|美股|基金|ETF|IPO|市值|市盈率|估值|涨跌|成交|期货|债券|国债|收益率|央行|美联储|利率|加息|降息|降准|通胀|货币|财政|关税|汇率|外汇|GDP|CPI|PPI|PMI|进出口|融资|并购|财报|盈利|亏损|净利润|营收|营业收入|定期报告|业绩/i;
    let best = null;
    for (const story of stories) {
      const date = story.published_at.slice(0, 10);
      if (!story.title || !story.url || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today || (best && date <= best.date)) continue;
      if (!financeContext.test(story.title + ' ' + story.summary)) continue;
      const lesson = related(story.title, 1)[0] || related(story.summary, 1)[0];
      if (lesson) best = {story, lesson, date};
    }
    return best;
  }
  globalThis.FEIFEI_LEARNING_CORE = {STORAGE_KEY, total, stages, petStyles, petById, canChoosePet, byId, normalizeState, mergeStates, growth, answer, nextLesson, related, pickStoryForLearning};
})();
