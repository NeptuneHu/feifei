/* Curated concept graph, built from the real course catalog. Edges express
   conceptual relationships, not deterministic financial forecasts. */
(() => {
  const {chapters,lessons}=globalThis.FEIFEI_LEARNING_DATA;
  const labels={stock:'股票',index:'指数',etf:'ETF',bond:'债券','fund-netvalue':'基金净值',exchange:'交易与订单',
    change:'涨跌幅',volume:'成交量与额',candle:'K线',bidspread:'买卖价差',marketcap:'市值与换手率','trend-data':'均线与时效',
    interest:'利率',cpi:'CPI',pmi:'PMI',gdp:'GDP',ppi:'PPI','policy-reading':'政策与预期',
    profit:'营收与利润',statements:'三张报表',pe:'市盈率PE',margin:'毛利率',cashflow:'经营现金流','pb-roe':'PB与ROE',
    risk:'收益与风险',diversify:'分散风险',verify:'事实与传言',compound:'复利与回撤',fees:'投资费用','learning-checklist':'财经观察清单'};
  const colors=['#b74c77','#cf8254','#477d91','#7965a1','#54846d'];
  const nodes=lessons.map(l=>({id:l.id,label:labels[l.id],title:l.title,chapter:l.chapterId,chapterIndex:l.chapterIndex,lessonIndex:l.lessonIndex,keywords:l.keywords,summary:l.intro,color:colors[l.chapterIndex]}));
  const byId=new Map(nodes.map(n=>[n.id,n]));
  const links=[
    ['stock','index','组成','多只股票按照指数编制规则构成指数。'],
    ['stock','marketcap','计算基础','每股价格与总股数共同决定简化市值。'],
    ['stock','statements','认识企业','持股代表部分所有权，理解报表有助于认识企业经营。'],
    ['stock','risk','风险暴露','股价与分红存在不确定性。'],
    ['index','etf','跟踪标的','许多ETF将特定指数作为跟踪目标。'],
    ['index','change','观察指标','指数涨跌幅反映该组资产相对基准的变化。'],
    ['etf','fund-netvalue','价值指标','ETF份额净值与场内市场价格可存在差异。'],
    ['etf','diversify','分散工具','一篮子资产可能分散个别标的风险，需核查持仓。'],
    ['etf','fees','成本因素','费用和交易摩擦可能影响基金净回报。'],
    ['bond','interest','价格关联','其他条件不变，固定利率债券市场价格通常与市场利率反向变化。'],
    ['bond','risk','风险暴露','债券也存在信用、利率及流动性风险。'],
    ['bond','diversify','资产类别','债券与股票属于不同资产类别，分散效果并不保证。'],
    ['exchange','bidspread','报价机制','买卖订单形成报价；买卖价差体现部分交易摩擦。'],
    ['exchange','volume','成交统计','只有匹配成交后才计入成交量和成交额。'],
    ['exchange','fees','交易成本','订单成交后可能发生佣金、适用税费及价差成本。'],
    ['fund-netvalue','change','变化基准','净值变化及现金分配影响基金回报。'],
    ['fund-netvalue','fees','成本因素','持续费用可能影响基金净资产与投资回报。'],
    ['change','candle','价格信息','K线和涨跌幅均使用价格数据，但统计口径不同。'],
    ['change','compound','计算基础','多期收益率要连乘而不是简单相加。'],
    ['candle','trend-data','历史统计','K线的历史收盘价可用于计算简单移动平均。'],
    ['volume','marketcap','计算关联','换手率将成交量与相应股本基数联系起来。'],
    ['volume','bidspread','流动性线索','成交活跃度与买卖价差分别反映流动性的不同方面。'],
    ['bidspread','fees','成本因素','买卖价差可能形成实际交易摩擦。'],
    ['bidspread','risk','风险线索','较差的流动性可能增加退出成本与价格不确定性。'],
    ['marketcap','pe','估值关联','市值与盈利可帮助理解市盈率的估值含义。'],
    ['trend-data','verify','时效校验','历史图表与实时行情需要明确数据时间和来源。'],
    ['interest','policy-reading','政策传导','政策利率变化可能经金融条件影响融资及经济活动。'],
    ['interest','cpi','实际购买力','名义收益与物价变化共同影响实际购买力。'],
    ['cpi','policy-reading','观察指标','消费价格变化是理解政策环境的一个参考指标。'],
    ['pmi','gdp','经济观察','PMI反映调查景气，GDP衡量产出，两者不能直接换算。'],
    ['pmi','policy-reading','经济观察','景气调查有助于理解政策背景，但不确定市场方向。'],
    ['gdp','policy-reading','宏观背景','GDP等指标帮助理解经济背景与政策目标。'],
    ['ppi','cpi','统计区分','PPI和CPI观察不同价格环节，不可直接等同。'],
    ['ppi','margin','成本线索','工业品价格变化可能通过成本或售价影响毛利，方向取决于实际经营。'],
    ['policy-reading','verify','证据校验','政策发布、实施、市场推断应区分；先核对原文。'],
    ['profit','margin','计算关联','营收、营业成本与费用共同影响利润和利润率。'],
    ['profit','statements','报表来源','收入与利润可在利润表中识别。'],
    ['profit','cashflow','交叉核对','会计确认的利润与实际现金收付可能不同。'],
    ['profit','pe','估值基础','盈利是市盈率的分母，需要辨明期间与口径。'],
    ['statements','cashflow','报表联读','现金流量表与利润表、资产负债表结合阅读。'],
    ['statements','pb-roe','报表基础','净资产、利润等数据用于理解PB与ROE。'],
    ['margin','cashflow','经营分析','盈利能力与现金回收从不同角度反映经营状况。'],
    ['pe','pb-roe','估值比较','PE、PB和ROE度量不同维度，须结合行业与风险。'],
    ['pb-roe','risk','风险判断','低估值或高ROE不构成保本与低风险保证。'],
    ['risk','diversify','风险管理','分散可缓解部分集中风险，不能消除所有风险。'],
    ['risk','compound','风险描述','回撤刻画峰值以后价值下降幅度。'],
    ['compound','fees','净回报','持续费用会减少多期净回报。'],
    ['verify','learning-checklist','实践步骤','判断来源、事实和不确定性是观察清单的重要步骤。'],
    ['policy-reading','learning-checklist','实践步骤','记录政策原文、传导假设及待验证条件。'],
    ['risk','learning-checklist','实践步骤','记录潜在风险、相反情景与证据。'],
    ['diversify','learning-checklist','实践步骤','比较资产时应检查持仓重叠及风险来源。']
  ].map(([from,to,type,explanation])=>({from,to,type,explanation}));
  function neighbors(id){
    return links.filter(e=>e.from===id||e.to===id).map(e=>({...e,other:byId.get(e.from===id?e.to:e.from)}));
  }
  function match(text,max=3){
    const value=String(text||'').toLowerCase();
    return nodes.map(n=>{
      const terms=[...new Set(n.keywords)].filter(k=>{if(!k)return false;const term=k.toLowerCase();return /^[a-z0-9]+$/i.test(term)?new RegExp('(^|[^a-z0-9])'+term+'($|[^a-z0-9])','i').test(value):value.includes(term);}).sort((a,b)=>b.length-a.length);
      const score=terms.reduce((sum,k)=>sum+Math.min(k.length,8)**2,0);
      return {node:n,terms,score};
    }).filter(x=>x.score>0).sort((a,b)=>b.score-a.score||a.node.lessonIndex-b.node.lessonIndex).slice(0,max);
  }
  function search(text,chapter=''){
    const term=String(text||'').trim().toLowerCase();
    return nodes.filter(n=>(!chapter||n.chapter===chapter)&&(!term||[n.label,n.title,...n.keywords].some(v=>v.toLowerCase().includes(term))));
  }
  globalThis.FEIFEI_GRAPH_CORE={nodes,links,chapters,colors,byId,neighbors,match,search};
})();
