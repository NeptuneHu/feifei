import {DEEPSEEK_MODEL, selectNews} from '../public/_worker.js';

const key = process.env.DEEPSEEK_API_KEY?.trim();
if (!key) {
  console.error('缺少 DEEPSEEK_API_KEY。请将密钥写入项目根目录的 .env 文件。');
  process.exitCode = 1;
} else {
  // A clearly synthetic fixture is sent only to test the same JSON contract as production.
  // It must never be published as real news or used as a market snapshot.
  const news = [{
    id: 'news-1',
    title: '联调用虚构消息：某交易市场公布投资者教育活动安排',
    summary: '联调样例：该活动计划介绍市场指数、交易规则和风险识别。此内容为测试材料，不代表真实新闻。',
    publishedAt: '2026-11-23 14:00:00',
    url: 'https://example.invalid/test-news'
  }];
  try {
    const story = await selectNews(key, news);
    console.log(`DeepSeek API 联调成功：${DEEPSEEK_MODEL}，结构校验通过。`);
    console.log(story ? '模型返回了通过校验的新闻精选（仅测试）。' : '模型返回有效的空精选（仅测试）。');
  } catch (error) {
    // Do not print errors or upstream bodies that could contain sensitive configuration.
    const networkCode = error?.cause?.code;
    if (error?.status) {
      console.error(`DeepSeek API 请求失败（HTTP ${error.status}）。`);
    } else if (networkCode === 'ENOTFOUND' || networkCode === 'EAI_AGAIN') {
      console.error('无法解析 api.deepseek.com，请检查当前网络；尚未验证密钥。');
    } else if (error?.name === 'TimeoutError' || networkCode === 'UND_ERR_CONNECT_TIMEOUT') {
      console.error('连接 DeepSeek 超时；尚未验证密钥。');
    } else if (error?.name === 'TypeError' && networkCode) {
      console.error('无法连接 DeepSeek 服务，请检查网络；尚未验证密钥。');
    } else {
      console.error('DeepSeek API 请求失败，或模型响应未通过结构校验。');
    }
    process.exitCode = 1;
  }
}
