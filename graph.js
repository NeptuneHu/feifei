(() => {
  'use strict';
  const graph=window.FEIFEI_GRAPH_CORE;
  const $=id=>document.getElementById(id),node=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
  const NS='http://www.w3.org/2000/svg';
  let selected='stock',chapter='',query='';
  const WIDTH=1800,HEIGHT=1240,CX=900,CY=620;
  let zoom=1,offsetX=0,offsetY=0,drag=null,suppressClick=false,expanded=false;
  const touches=new Map();let pinch=null;
  // Compact, two-line memory cues derived from the corresponding course.
  const cues={
    stock:['含义：公司的一部分所有权','收益：价格变化与可能的分红'],
    index:['含义：一组证券的加权表现','注意：指数上涨不代表个股齐涨'],
    etf:['含义：可在交易所交易的基金','要点：了解跟踪标的和实际持仓'],
    bond:['含义：发行人向投资者借款','风险：信用、利率与流动性'],
    'fund-netvalue':['净值：基金净资产 ÷ 份额','区分：份额净值与市场价格'],
    exchange:['委托：市价与限价等交易指令','成交：买卖订单成功匹配'],
    change:['涨跌额＝现价－前收参考价','涨跌幅＝涨跌额÷前收参考价×100%'],
    volume:['成交量：实际交易的证券数量','成交额：实际成交的货币金额'],
    candle:['四价：开盘、收盘、最高、最低','影线：反映周期内价格范围'],
    bidspread:['价差：卖一报价－买一报价','意义：流动性与交易摩擦线索'],
    marketcap:['市值＝股价 × 总股数','换手率：成交量与对应股本之比'],
    'trend-data':['均线：一段时间价格的平均值','注意：数据周期、来源和时效'],
    interest:['含义：使用资金的价格','传导：影响融资成本与经济活动'],
    cpi:['含义：居民消费价格变化','比较：区分同比与环比'],
    pmi:['含义：采购经理景气调查','分界：50 表示扩张与收缩的界线'],
    gdp:['含义：一定时期内最终产品与服务价值','区分：经济总量与实际增长率'],
    ppi:['含义：工业生产者出厂价格变化','联系：成本、售价与企业经营'],
    'policy-reading':['先看：政策原文、日期与对象','再看：传导机制与待验证条件'],
    profit:['营收：销售商品或服务的收入','利润：收入扣除相关成本费用'],
    statements:['资产负债表：财务状况','利润表与现金流量表：经营与收付'],
    pe:['PE＝股价 ÷ 每股收益','注意：盈利期间与行业差异'],
    margin:['毛利率＝毛利润 ÷ 营收','区分：毛利润与净利润'],
    cashflow:['含义：经营活动中的现金流量','对照：利润不等于现金流入'],
    'pb-roe':['PB＝股价 ÷ 每股净资产','ROE：净利润与净资产之比'],
    risk:['收益：价值变动及现金分配','风险：收益不确定及可能损失'],
    diversify:['方法：分散资产与风险来源','注意：分散不等于消除风险'],
    verify:['核查：来源、日期与原始证据','区分：事实、推测与观点'],
    compound:['复利：多期收益率连乘计算','回撤：从历史峰值下降的幅度'],
    fees:['类型：交易成本与持有费用','净收益：考虑实际发生的成本'],
    'learning-checklist':['记录：事实、概念与可能解释','复盘：风险、证据与不确定性']
  };
  // Five colored chapter branches, with uniform lesson spacing and no cross-line clutter.
  const branches=[
    {side:-1,y:220,label:'认识金融市场'},
    {side:1,y:325,label:'学会看盘'},
    {side:1,y:915,label:'读懂财经新闻'},
    {side:-1,y:620,label:'认识上市公司'},
    {side:-1,y:1020,label:'理性观察市场'}
  ].map((b,i)=>({...b,chapter:graph.chapters[i],color:graph.colors[i],x:CX+b.side*222}));
  const positions=new Map(graph.nodes.map(n=>{
    const b=branches[n.chapterIndex];
    return [n.id,{x:CX+b.side*431,y:b.y+(n.lessonIndex-2.5)*63,side:b.side}];
  }));
  const svgEl=(tag,attrs={})=>{const e=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));return e;};
  const button=(text,fn,cls='graph-button')=>{const b=node('button',cls,text);b.type='button';b.addEventListener('click',fn);return b;};
  const emit=(name,detail)=>window.dispatchEvent(new CustomEvent(name,{detail}));
  function select(id,center=false){if(!graph.byId.has(id))return;selected=id;if(center){const p=positions.get(id);zoom=Math.max(1.7,zoom);offsetX=p.x+p.side*118-WIDTH/zoom/2;offsetY=p.y-HEIGHT/zoom/2;}render();}
  function label(parent,text,x,y,attrs={}){
    const t=svgEl('text',{x,y,'dominant-baseline':'middle',...attrs});t.textContent=text;parent.append(t);return t;
  }
  function curve(parent,ax,ay,bx,by,color,width=2,opacity=1){
    const mid=(ax+bx)/2;
    parent.append(svgEl('path',{d:`M ${ax} ${ay} C ${mid} ${ay}, ${mid} ${by}, ${bx} ${by}`,fill:'none',stroke:color,'stroke-width':width,opacity,'stroke-linecap':'round'}));
  }
  function makeNode(parent,n,p,related,completed){
    const {x,y,side}=p,w=156,h=35,active=n.id===selected,color=n.color;
    const group=svgEl('g',{transform:`translate(${x} ${y})`,role:'button',tabindex:0,'aria-label':n.title,'aria-pressed':String(active),class:'graph-svg-node'});
    const title=svgEl('title');title.textContent=n.title+' · 点击查看课程';group.append(title);
    // Two compact, readable leaf branches. Both also act as the lesson entry.
    const stem=side*w/2,near=side*116,far=side*435;
    for(let i=0;i<2;i++){
      const ly=i===0?-15:15;
      curve(group,stem,0,near,ly,color,1.7,.75);
      group.append(svgEl('line',{x1:near,y1:ly,x2:far,y2:ly,stroke:color,'stroke-width':1.3,opacity:.62,'stroke-linecap':'round'}));
      label(group,cues[n.id][i],side===1?near+5:far+4,ly-8,{'font-size':14.5,fill:'#51454c','font-weight':450});
    }
    group.append(svgEl('rect',{class:'graph-lesson-pill',x:-w/2,y:-h/2,width:w,height:h,rx:7,fill:active?color:related?'#fff6f9':'#fff',stroke:color,'stroke-width':active?2.8:related?2:1.2}));
    label(group,(completed.has(n.id)?'✓ ':'')+n.label,0,1,{'font-size':17,'text-anchor':'middle',fill:active?'#fff':color,'font-weight':700});
    const open=()=>select(n.id);group.addEventListener('click',()=>{if(!suppressClick)open();});group.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open();}});
    parent.append(group);
  }
  function updateViewport(){
    const w=WIDTH/zoom,h=HEIGHT/zoom;
    offsetX=w>=WIDTH?(WIDTH-w)/2:Math.max(0,Math.min(WIDTH-w,offsetX));
    offsetY=h>=HEIGHT?(HEIGHT-h)/2:Math.max(0,Math.min(HEIGHT-h,offsetY));
    $('graph-svg').setAttribute('viewBox',`${offsetX} ${offsetY} ${w} ${h}`);
    $('graph-zoom-label').textContent=Math.round(zoom*100)+'%';
    $('graph-zoom-in').disabled=zoom>=5;
    $('graph-zoom-out').disabled=zoom<=.5;
  }
  function zoomBy(factor,fx=.5,fy=.5){
    const next=Math.max(.5,Math.min(5,zoom*factor));
    const ax=offsetX+WIDTH/zoom*fx,ay=offsetY+HEIGHT/zoom*fy;
    zoom=next;offsetX=ax-WIDTH/zoom*fx;offsetY=ay-HEIGHT/zoom*fy;updateViewport();
  }
  function fit(){zoom=1;offsetX=0;offsetY=0;updateViewport();}
  function draw(){
    const svg=$('graph-svg');svg.replaceChildren();
    const edges=svgEl('g'),vertices=svgEl('g');svg.append(edges,vertices);
    const rootW=174,chapterW=168,rootH=68;
    const completed=new Set(window.FEIFEI_LEARN?.getState()?.completed||[]);
    const related=new Set(graph.neighbors(selected).map(e=>e.other.id));
    for(const b of branches){
      const {x,y,side,color}=b;
      const members=graph.nodes.filter(n=>n.chapter===b.chapter.id);
      const progress=members.filter(n=>completed.has(n.id)).length;
      // Start on separate points along the center label to keep the trunks distinct.
      const rootY=CY+Math.max(-23,Math.min(23,(y-CY)*.08));
      curve(edges,CX+side*rootW/2,rootY,x-side*chapterW/2,y,color,7.5,.86);
      for(const n of members){
        const p=positions.get(n.id);
        curve(edges,x+side*chapterW/2,y,p.x-side*78,p.y,color,n.id===selected?3.5:2.2,n.id===selected?1:.78);
      }
      edges.append(svgEl('rect',{x:x-chapterW/2,y:y-26,width:chapterW,height:52,rx:12,fill:color,'stroke-width':0}));
      label(edges,b.label,x,y-6,{'font-size':17,'text-anchor':'middle',fill:'#fff','font-weight':750});
      label(edges,`${progress}/${members.length} 已学习`,x,y+13,{'font-size':11.5,'text-anchor':'middle',fill:'#fff',opacity:.92});
    }
    edges.append(svgEl('rect',{x:CX-rootW/2,y:CY-rootH/2,width:rootW,height:rootH,rx:13,fill:'#fff8fa',stroke:'#b74c77','stroke-width':3.2}));
    label(edges,'肥肥财经',CX,CY-11,{'font-size':23,'text-anchor':'middle',fill:'#9b4568','font-weight':800});
    label(edges,'财经知识图谱',CX,CY+15,{'font-size':14,'text-anchor':'middle',fill:'#95687a','font-weight':600});
    for(const n of graph.nodes)makeNode(vertices,n,positions.get(n.id),related.has(n.id),completed);
    updateViewport();
    $('graph-visual-caption').textContent='从中央向外阅读：五大主题 → 30 节课程 → 核心要点。滚轮、双指或 ＋ / − 缩放，拖动空白处移动；点击知识点查看课程和概念关联。';
  }
  function setupViewport(){
    const svg=$('graph-svg');
    $('graph-zoom-in').addEventListener('click',()=>zoomBy(1.25));
    $('graph-zoom-out').addEventListener('click',()=>zoomBy(.8));
    $('graph-zoom-reset').addEventListener('click',fit);
    $('graph-expand').addEventListener('click',()=>setExpanded(!expanded));
    $('graph-detail-jump').addEventListener('click',()=>{
      setExpanded(false);
      $('graph-node-detail').scrollIntoView?.({behavior:'smooth',block:'start'});
    });
    window.addEventListener('keydown',e=>{if(e.key==='Escape'&&expanded)setExpanded(false);});

    const metrics=()=>{const r=svg.getBoundingClientRect(),scale=Math.max(.0001,Math.min(r.width/(WIDTH/zoom),r.height/(HEIGHT/zoom)));return {scale,left:r.left+(r.width-WIDTH/zoom*scale)/2,top:r.top+(r.height-HEIGHT/zoom*scale)/2};};
    svg.addEventListener('wheel',e=>{
      e.preventDefault();const m=metrics();
      zoomBy(Math.exp(-Math.max(-240,Math.min(240,e.deltaY))*.0025),
        Math.max(0,Math.min(1,(e.clientX-m.left)/(WIDTH/zoom*m.scale))),
        Math.max(0,Math.min(1,(e.clientY-m.top)/(HEIGHT/zoom*m.scale))));
    },{passive:false});
    const gesture=()=>{const [a,b]=touches.values();return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.hypot(a.x-b.x,a.y-b.y)};};
    svg.addEventListener('pointerdown',e=>{
      if(e.pointerType==='touch'){
        touches.set(e.pointerId,{x:e.clientX,y:e.clientY});
        if(touches.size===2){pinch=gesture();drag=null;suppressClick=true;
          for(const id of touches.keys())svg.setPointerCapture?.(id);
          return;
        }
        if(touches.size>2)return;
      }
      suppressClick=false;
      if(e.button!==0||e.target.closest?.('.graph-svg-node'))return;
      drag={id:e.pointerId,x:e.clientX,y:e.clientY,lastX:e.clientX,lastY:e.clientY,moved:false};
      svg.setPointerCapture?.(e.pointerId);
    });
    svg.addEventListener('pointermove',e=>{
      if(touches.has(e.pointerId)){
        touches.set(e.pointerId,{x:e.clientX,y:e.clientY});
        if(pinch&&touches.size>=2){
          const next=gesture(),m=metrics();
          const fx=Math.max(0,Math.min(1,(pinch.x-m.left)/(WIDTH/zoom*m.scale)));
          const fy=Math.max(0,Math.min(1,(pinch.y-m.top)/(HEIGHT/zoom*m.scale)));
          zoomBy(next.d/Math.max(1,pinch.d),fx,fy);
          const updated=metrics();
          offsetX-=(next.x-pinch.x)/updated.scale;offsetY-=(next.y-pinch.y)/updated.scale;
          pinch=next;updateViewport();return;
        }
      }
      if(!drag||drag.id!==e.pointerId)return;
      const m=metrics();
      if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>4)drag.moved=true;
      if(!drag.moved)return;
      offsetX-=(e.clientX-drag.lastX)/m.scale;
      offsetY-=(e.clientY-drag.lastY)/m.scale;
      drag.lastX=e.clientX;drag.lastY=e.clientY;updateViewport();
    });
    const end=e=>{touches.delete(e.pointerId);if(pinch){if(touches.size<2)pinch=null;else pinch=gesture();suppressClick=true;return;}if(!drag||drag.id!==e.pointerId)return;suppressClick=drag.moved;drag=null;};
    svg.addEventListener('pointerup',end);svg.addEventListener('pointercancel',end);
    svg.addEventListener('click',()=>{suppressClick=false;});
  }
  function setExpanded(value){
    expanded=value;
    $('graph-canvas-card').classList.toggle('graph-expanded',expanded);
    const b=$('graph-expand');b.textContent=expanded?'退出全屏 ×':'⛶ 全屏查看';b.setAttribute('aria-pressed',String(expanded));
  }
  function renderList(){
    const results=graph.search(query,chapter),list=$('graph-results');
    list.replaceChildren(...results.map(n=>{const b=button(n.label,()=>select(n.id,true),'graph-result'+(n.id===selected?' selected':''));b.style.setProperty('--node-color',n.color);return b;}));
    list.hidden=!query.trim()&&!chapter;
    $('graph-result-count').textContent=list.hidden?'点击图中的知识点，或按关键词搜索定位。':results.length+' 个结果';
    if(!results.length)list.append(node('p','graph-muted','没有匹配的知识点，换个关键词试试。'));
  }
  function renderDetail(){
    const n=graph.byId.get(selected),detail=$('graph-node-detail');
    $('graph-detail-jump').textContent='查看「'+n.label+'」详情 ↓';
    const done=window.FEIFEI_LEARN?.getState()?.completed?.includes(n.id);
    detail.replaceChildren(node('p','graph-kicker',graph.chapters[n.chapterIndex].title+(done?' · 已学习':' · 待学习')),node('h2','graph-detail-title',n.label),node('p','graph-description',n.summary));
    const actions=node('div','graph-actions');actions.append(button(done?'复习课程 →':'开始学习 →',()=>emit('feifei:open-learning',{lessonId:n.id}),'learn-primary'),button('问肥肥 ✦',()=>emit('feifei:ask-lesson',{question:'请用通俗例子解释'+n.label+'，并说明它与财经新闻或其他知识点的联系；不提供投资建议。'})));detail.append(actions);
    detail.append(node('h3','graph-subhead','直接关联 · '+graph.neighbors(n.id).length));
    const rel=node('div','graph-relations');
    for(const e of graph.neighbors(n.id)){
      const card=node('article','graph-relation');const top=node('div','graph-relation-head');
      top.append(button(e.other.label+' ↗',()=>select(e.other.id,true),'graph-relation-link'),node('small','graph-badge',e.type));
      card.append(top,node('p',null,e.explanation));rel.append(card);
    }
    detail.append(rel,node('h3','graph-subhead','相关简报 · 关键词匹配'));
    const news=node('div','graph-news');
    const matches=(window.FEIFEI_GRAPH_CONTEXT?.()||[]).flatMap(item=>{
      const match=graph.match(item.title+' '+item.text,graph.nodes.length).find(x=>x.node.id===n.id);
      return match?[{...item,terms:match.terms,score:match.score}]:[];
    }).sort((a,b)=>b.date.localeCompare(a.date)||b.score-a.score).slice(0,5);
    for(const item of matches){const b=button(item.title,()=>emit('feifei:open-brief',{date:item.date}),'graph-news-link');news.append(b,node('small','graph-muted',item.date+' · '+item.terms.slice(0,3).join('、')));}
    if(!matches.length)news.append(node('p','graph-muted','近期已发布简报未匹配到此概念，仍可学习课程。'));
    detail.append(news);
  }
  function render(){draw();renderList();renderDetail();}
  function init(){
    $('graph-search').addEventListener('input',e=>{query=e.target.value;renderList();});
    $('graph-chapter').addEventListener('change',e=>{chapter=e.target.value;renderList();});
    setupViewport();
    $('graph-count').textContent=graph.nodes.length+' 个知识点 · '+graph.links.length+' 条关系';
    window.addEventListener('feifei:learning-progress',()=>{if(!$('view-graph').hidden)render();});
    window.addEventListener('feifei:auth-change',()=>{if(!$('view-graph').hidden)render();});
  }
  init();window.FEIFEI_GRAPH={activate:render,setNode:id=>{if(graph.byId.has(id))selected=id;fit();}};
})();
