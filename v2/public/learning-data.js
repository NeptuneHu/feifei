/* Original bite-size lessons. Examples are fictional, not market quotations. */
(() => {
  const src = (name, url) => ({name, url});
  const stock = src('美国 SEC 投资者教育：Stocks', 'https://www.investor.gov/introduction-investing/investing-basics/investment-products/stocks');
  const index = src('上交所投教：指数的基本知识', 'https://pujiang.sse.com.cn/ListedCompany/learning/learning2/c/10774245/files/c91fb644345f4179af12a775e08e6961.pdf');
  const etf = src('上海证券交易所：什么是 ETF', 'https://etf.sse.com.cn/fund/learning/knowledge/c/5704301.shtml');
  const price = src('证券期货业统计指标标准：涨跌幅', 'https://www.sse.com.cn/lawandrules/regulations/csrcannoun/c/10118129/files/4e7be4f65d9246f19d637885b0ecfdfb.pdf');
  const volume = src('证券期货业统计指标标准：成交数量与金额', 'https://www.sse.com.cn/lawandrules/regulations/csrcannoun/c/10117495/files/18451ca208334c52838ae556b8ca9078.pdf');
  const candle = src('南京证券投教基地：什么是 K 线图', 'https://edu.njzq.cn/xxpl/article/965');
  const interest = src('英格兰银行：What are interest rates?', 'https://www.bankofengland.co.uk/explainers/what-are-interest-rates');
  const cpi = src('国家统计局：什么是居民消费价格指数（CPI）', 'https://www.stats.gov.cn/zs/tjws/zytjzbqs/jmxxggzs/202409/t20240910_1956353.html');
  const pmi = src('国家统计局：什么是采购经理指数（PMI）', 'https://www.stats.gov.cn/zs/tjws/tjzb/202301/t20230101_1903972.html');
  const statements = src('美国 SEC：Beginners’ Guide to Financial Statements', 'https://www.sec.gov/about/reports-publications/beginners-guide-financial-statements');
  const pe = src('美国 SEC 投资者教育：Price-earnings Ratio', 'https://www.investor.gov/introduction-investing/investing-basics/glossary/price-earnings-pe-ratio');
  const risk = src('美国 SEC 投资者教育：Investment Products', 'https://www.investor.gov/introduction-investing/investing-basics/investment-products');
  const diversity = src('美国 SEC 投资者教育：Asset Allocation and Diversification', 'https://www.investor.gov/introduction-investing/getting-started/asset-allocation');
  const verify = src('美国 SEC 投资者教育：Social Media and Investment Fraud', 'https://www.investor.gov/introduction-investing/general-resources/news-alerts/alerts-bulletins/investor-alerts/social-media-and-investment-fraud-investor-alert');
  const chapters = [
    {id: 'market', title: '认识金融市场', subtitle: '从股票、指数到 ETF，先认识每天看到的数字。', lessons: [
      {id: 'stock', title: '股票到底是什么？', keywords: ['股票', '股东', '持股'], duration: 2,
       intro: '买股票，就相当于获得一家股份公司的部分所有权，而不是借钱给它。持有股票的人叫股东。',
       points: ['股东承担企业经营和市场价格波动的风险，股价可能上涨，也可能下跌。','公司可能向股东分配股利，但分红并非保证，具体权益取决于股份类别及公司规定。','在交易所看到的股价，是市场参与者交易形成的价格，不等于公司全部价值。'],
       example: '假设一家虚构公司共有100份同类股份，小肥持有1份，他拥有其中1%的股份。公司经营变差时，这份股份的价格也可能下跌。',
       takeaway: '股票代表所有权，不是保本存款。', refs:[stock],
       quiz:{prompt:'买入一家公司普通股，最准确的理解是？',options:['把钱借给公司，并保证固定利息','获得公司的一部分股权，并承担风险','存入银行，保证随时按原价取回'],correct:1,explanation:'普通股代表公司所有权的一部分。股票价格和分红都可能变化，不保证本金及收益。'}},
      {id: 'index', title: '指数是市场的温度计', keywords: ['指数', '上证', '深证', '创业板'], duration: 2,
       intro: '股票太多，逐一观察很费力。股票指数把一组股票按一定规则汇总为一个数值，让人观察这组股票的整体表现。',
       points: ['不同指数的样本与权重规则不同，反映的市场范围也可能不同。','指数上涨不表示其中每家公司都上涨；权重较大的股票可能对指数影响更明显。','上证指数、深证成指、创业板指可以作为观察 A 股不同市场范围的参考。'],
       example: '假设某组股票的指数从1000点升到1010点，指数上涨1%。组内仍可能有下跌股票。',
       takeaway: '指数是观察市场的一把尺子，而非每只股票的涨跌清单。', refs:[index],
       quiz:{prompt:'某股票指数今天上涨，说明什么？',options:['该组股票的综合表现上涨','组内每只股票都上涨','明天一定继续上涨'],correct:0,explanation:'指数由多只股票按规则计算，综合上涨不代表所有样本股票上涨，更不能确定下一日走势。'}},
      {id: 'etf', title: '基金和 ETF 有什么区别？', keywords: ['ETF', '基金', '指数基金'], duration: 3,
       intro: '基金把投资者的资金集中起来，按照基金合同投资一组资产。ETF 是可在证券交易所买卖的一类基金。',
       points: ['A 股市场常见的 ETF 跟踪特定指数，价格随基金持有资产和市场交易变化。','ETF 可以通过证券账户在交易所买卖；不同基金的管理方式、交易机制与费用不同。','一篮子资产不意味着没有风险。集中于单个行业的基金仍可能承受较集中的市场风险。'],
       example: '虚构的“水果指数”由苹果、梨和橙子三个行业组成。跟踪它的假设 ETF 试图反映整篮组合的表现，而不是只跟踪苹果公司。',
       takeaway: 'ETF 是一种基金形式；是否分散、风险多大，要看它实际持有什么。', refs:[etf,diversity],
       quiz:{prompt:'下列关于 ETF 的说法，哪项正确？',options:['ETF 都保证本金','所有 ETF 都投资完全相同的股票','ETF 可以在交易所交易，其风险取决于所持资产等因素'],correct:2,explanation:'ETF 是在交易所交易的基金。不同产品的标的和风险各不相同，不保证收益。'}}
    ]},
    {id:'reading',title:'学会看盘',subtitle:'学会读涨跌、成交和 K 线，而不是猜明天。',lessons:[
      {id:'change',title:'涨跌额与涨跌幅',keywords:['涨跌幅','涨跌额','昨收','收盘价'],duration:2,
       intro:'同样上涨1元，对5元和100元的股票意味着不同的相对变化。涨跌幅把价格变化与参考价格联系起来。',
       points:['普通日行情的涨跌额＝最新价格－前收盘参考价格。','涨跌幅＝（最新价格－前收盘参考价格）÷前收盘参考价格×100%。','盘中价格是当时的快照，收盘后才有当日收盘结果；特殊交易情形的参考价可能另有规则。'],
       example:'虚构股票昨收10元，现价10.5元：涨跌额0.5元，涨跌幅5%。',takeaway:'比较变化，先确认基准和时间，再看百分比。',refs:[price],
       quiz:{prompt:'某虚构股票昨收20元，现价22元，涨跌幅为多少？',options:['2%','10%','20%'],correct:1,explanation:'（22－20）÷20×100%＝10%，而2元是涨跌额。'}},
      {id:'volume',title:'成交量与成交额',keywords:['成交量','成交额','放量','缩量'],duration:2,
       intro:'价格告诉你交易发生在哪个价位，成交量和成交额告诉你交易规模。两者是不同单位的指标。',
       points:['成交量统计已实际成交的证券数量，通常以股或手等单位显示。','成交额统计已成交交易的金额，通常以元等货币单位显示。','成交活跃不等于价格一定上涨，因为每笔已成交的交易都有买卖双方。'],
       example:'假设100股以每股10元成交，又有200股以每股11元成交，共成交300股，成交额为3200元。',takeaway:'量是交易数量，额是交易金额；不能仅凭成交量判断涨跌方向。',refs:[volume],
       quiz:{prompt:'只发生一笔100股、每股8元的交易，成交额是多少？',options:['800元','100元','8元'],correct:0,explanation:'成交金额＝成交数量×成交价格，所以是800元；成交量是100股。'}},
      {id:'candle',title:'K 线为什么有柱子和影线？',keywords:['K线','K 线','蜡烛图','影线','开盘价'],duration:3,
       intro:'每根 K 线概括一个时间周期的四个价格：开盘、收盘、最高和最低。它压缩的是已发生的价格信息。',
       points:['实体两端是开盘价和收盘价，实体长短体现两者差距。','影线记录最高或最低价超出实体的部分；价格相等时，某段影线可能没有长度。','不同市场与软件的颜色习惯可能不同，应先看图例；K 线不能保证未来方向。'],
       example:'虚构日线：开10元、收11元、高12元、低9元。实体跨10至11元，上影线延到12元，下影线到9元。',takeaway:'先把四个价格读准确，再讨论走势，不把图形当成预测保证。',refs:[candle],
       quiz:{prompt:'一根完整的日 K 线主要使用哪四个价格？',options:['昨收、现价、成交量、成交额','买价、卖价、手续费、税','开盘、收盘、最高、最低'],correct:2,explanation:'K 线记录同一周期的开盘、收盘、最高及最低价格。'}}
    ]},
    {id:'news',title:'读懂财经新闻',subtitle:'认识利率、CPI、PMI，听懂宏观经济的语言。',lessons:[
      {id:'interest',title:'利率是什么意思？',keywords:['利率','降息','加息','利息','货币政策'],duration:3,
       intro:'利率可以理解为资金在一定期间内的价格。借款人通常支付利息，储户可能获得利息。',
       points:['利率要结合本金和期限理解，不能把年利率直接当成月利率。','政策利率的调整可能经过金融体系影响贷款、储蓄及消费投资活动，但传导不一定同步或完全。','利率变动对市场有多种影响，不能据此简单断言股市必涨或必跌。'],
       example:'仅为计算示例：本金1000元，年利率2%，按一年单利且忽略费用，利息为20元。',takeaway:'利率是资金价格，影响机制比单一涨跌判断更重要。',refs:[interest],
       quiz:{prompt:'1000元本金，年利率2%，一年单利且不计费用，利息是？',options:['2元','20元','200元'],correct:1,explanation:'1000×2%×1＝20元，期限、计息方式与费用会影响实际金额。'}},
      {id:'cpi',title:'CPI：生活价格变了多少？',keywords:['CPI','居民消费价格','通胀','通货膨胀'],duration:2,
       intro:'居民消费价格指数（CPI）反映居民消费商品和服务价格水平的总体变化，不是某一种商品的价格。',
       points:['CPI 综合观察一篮子消费品与服务价格，并按统计方法赋予权重。','同比与去年同期比较，环比与上期比较；阅读新闻时要分清两者。','CPI 上涨不意味着每项商品都变贵，也不完整代表全社会一切价格的变化。'],
       example:'假设一篮子消费品和服务上月成本为100元，本月同样组合为101元，在这个简化例子中环比价格上涨1%。',takeaway:'CPI 看总体消费价格变化，时间比较基准尤其关键。',refs:[cpi],
       quiz:{prompt:'新闻称 CPI 同比上涨，最恰当的理解是？',options:['与去年同期相比，居民消费价格总体上升','所有商品价格都上涨相同幅度','居民收入必然增加'],correct:0,explanation:'同比的基准是去年同期。CPI 衡量总体消费价格，不意味着每项商品或收入同步上升。'}},
      {id:'pmi',title:'PMI：经济景气的信号',keywords:['PMI','采购经理指数','景气','扩张','收缩'],duration:2,
       intro:'采购经理指数（PMI）来自对企业采购经理的调查，反映经济活动的景气变化。新闻中的50是一条重要分界线。',
       points:['PMI 通常按月统计，制造业与非制造业指标反映不同领域。','高于50通常表示相应经济活动相对上月扩张，低于50通常表示收缩。','PMI 是景气调查指标；49%不等于GDP下降1%，也不代表股价会按同样比例变化。'],
       example:'假设某月制造业PMI为49.5%，该指标低于50，提示制造业景气相对上月有所收缩。若升至50.5%，则跨越扩张与收缩的分界。',takeaway:'理解50这条分界，注意它衡量景气方向，不是产出增长率。',refs:[pmi],
       quiz:{prompt:'制造业 PMI 从49升至49.8，应该怎样理解？',options:['GDP必然增加0.8%','已经跨入扩张区间','景气指标改善，但仍低于50的临界水平'],correct:2,explanation:'49.8仍低于50，表示收缩区间；指标上升代表较上期有所改善，但不等于GDP或股价变化幅度。'}}
    ]},
    {id:'company',title:'认识上市公司',subtitle:'从经营成果、报表和估值，理解公司而不只看价格。',lessons:[
      {id:'profit',title:'营收和利润不是一回事',keywords:['营收','收入','利润','净利润','成本'],duration:2,
       intro:'营收主要反映企业销售商品或提供服务等带来的收入，利润反映扣除相关成本、费用等之后的经营成果。',
       points:['收入增长并不必然带来利润增长，成本和费用可能增长更快。','毛利润、营业利润、净利润是不同层次的指标，阅读时要确认具体名称。','比较企业应尽量采用可比的时期和指标，并结合业务背景。'],
       example:'简化的虚构小店：收入1000元，各项成本费用合计850元，忽略其他因素时利润为150元。下一期收入增长，若成本增长更快，利润可能反而下降。',takeaway:'收入是生意做了多少，利润是扣除相关成本费用后剩下多少。',refs:[statements],
       quiz:{prompt:'一家公司营收增长，净利润一定增长吗？',options:['一定，所有收入都会成为净利润','不一定，还取决于成本费用等因素','一定，只要股价上涨即可'],correct:1,explanation:'营收与净利润衡量不同方面，成本、费用和其他因素可能导致利润与收入变化方向不同。'}},
      {id:'statements',title:'三张财务报表分别看什么？',keywords:['财务报表','资产负债表','利润表','现金流量表','现金流'],duration:3,
       intro:'财务报表像企业的体检报告。资产负债表、利润表和现金流量表从不同角度描绘企业。',
       points:['资产负债表是某一时点的财务状况，展示资产、负债和所有者权益。','利润表记录一个期间内收入、费用及利润等经营成果。','现金流量表展示期间内现金的流入和流出。账面有利润，不代表现金已经收到。'],
       example:'假设一家公司已完成赊销并确认收入，但客户尚未付款。利润表可能记录经营成果，现金流却暂未收回相应现金。',takeaway:'三个角度相互补充，不能用一个利润数字代替全部财务状况。',refs:[statements],
       quiz:{prompt:'想了解企业一段时期实际收付现金的情况，主要看哪张表？',options:['现金流量表','资产负债表','股价走势图'],correct:0,explanation:'现金流量表记录期间内现金流入流出；利润表记录经营成果，资产负债表记录时点财务状况。'}},
      {id:'pe',title:'市盈率 PE 是什么？',keywords:['市盈率','PE','P/E','估值','每股收益'],duration:3,
       intro:'市盈率（P/E）把每股市场价格与对应的每股收益联系起来，是观察股票估值的常见比率之一。',
       points:['在每股收益为正且时期明确时，市盈率＝每股价格÷每股收益。','不同计算方式可能采用历史、滚动或预期盈利，比较时要使计算基础一致。','市盈率较高或较低本身不能判断股票好坏；利润为零或亏损时，该指标的常规解释也可能失去意义。'],
       example:'假设股票每股价格20元、对应年度每股收益2元，其市盈率为10倍。该例仅说明计算，不代表合理价值。',takeaway:'PE 是价格相对盈利的比率，不是买卖信号。',refs:[pe],
       quiz:{prompt:'虚构公司的股价30元，过去一年每股收益3元，按该收益计算的市盈率是多少？',options:['3倍','30倍','10倍'],correct:2,explanation:'30÷3＝10倍。比较市盈率还要留意收益期间、盈利质量、行业差异等。'}}
    ]},
    {id:'observe',title:'学会理性观察市场',subtitle:'最后建立风险意识与独立阅读财经信息的习惯。',lessons:[
      {id:'risk',title:'收益与风险如何理解？',keywords:['收益率','风险','亏损','保本','波动'],duration:2,
       intro:'收益是投资表现的一部分，风险是结果不确定及遭受损失的可能性。两者应放在一起考虑。',
       points:['潜在高回报往往伴随较高风险，但承担风险不保证获得高回报。','已实现收益与账面浮动收益不同，实际结果还可能受到费用、税费等影响。','“保证高收益、几乎没有风险”的承诺值得警惕，不应当作可信的市场规律。'],
       example:'假设投入100元，价值先升到120元、后跌到90元。如果尚未卖出，价格变化是账面变化；最终投资结果仍存在不确定性。',takeaway:'理解可能的损失，比只记住涨幅更重要。',refs:[risk],
       quiz:{prompt:'关于高回报和风险，哪句话最正确？',options:['承担更多风险，就保证获得更多收益','较高潜在回报常伴随较高风险，但结果无法保证','只要过去涨过，以后就不会亏损'],correct:1,explanation:'风险与潜在回报有关联，不具有保证关系；历史表现也不能确定未来结果。'}},
      {id:'diversify',title:'为什么提倡分散风险？',keywords:['分散','组合','相关性','集中风险','篮子'],duration:2,
       intro:'分散化是把风险暴露分布在不同资产或项目中，避免结果过度依赖单一公司或单一因素。',
       points:['不同资产若受不同因素影响，部分波动可能相互抵消。','持有多个名字不等于真正分散；若集中在同一行业，它们可能同时波动。','分散可以降低某些集中风险，但不能消除全部风险，也不保证不亏损。'],
       example:'虚构组合 A 全部依赖一家果汁店；组合 B 涉及多个不同业务。如果单家门店出问题，A 的结果更集中于该门店，但 B 仍面临整体经济风险。',takeaway:'分散的是风险来源，而不只是持有数量。',refs:[diversity],
       quiz:{prompt:'分散风险的目的是什么？',options:['减少对单一风险来源的依赖','保证每年正收益','消除所有市场风险'],correct:0,explanation:'分散有助于减轻集中风险，但无法消除市场整体波动或保证收益。'}},
      {id:'verify',title:'区分事实、解读和传言',keywords:['核验','原文','事实','观点','传言','来源'],duration:3,
       intro:'财经快讯里可能同时存在数据事实、分析观点和未经证实的传言。阅读时要先区分它们。',
       points:['核对发布机构、原文链接、发布时间和适用范围，关注是否有后续更正。','明确新闻中的“已经公布”“预计”“分析认为”等表述所代表的证据强度。','不要把市场变动与同日新闻的同时出现直接写成确定因果，也不要仅凭社交平台消息做决定。'],
       example:'虚构报道写道“某机构公布一项政策；分析人士预计行业可能受益。”前半句在公告核实后可视为事实，后半句仍是有条件的观点。',takeaway:'先问证据从哪里来，再问结论有什么边界。',refs:[verify],
       quiz:{prompt:'看到“专家预测某行业必涨”的转发，最恰当的第一步是？',options:['立即认为预测已经成为事实','只看转发数量判断真假','核对原始发布者和具体依据，区分预测与已发生事实'],correct:2,explanation:'预测与已发生的事实不同。优先验证出处和证据，留意条件和不确定性。'}}
    ]}
  ];
  const lessons = chapters.flatMap((chapter, chapterIndex) => chapter.lessons.map((lesson, lessonIndex) => ({...lesson, chapterId: chapter.id, chapterIndex, lessonIndex})));
  globalThis.FEIFEI_LEARNING_DATA = {chapters, lessons};
})();
