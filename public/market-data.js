(function () {
  const indexFeeds = [
    {name: '上证指数', channel: 'sh1', code: '000001'},
    {name: '深证成指', channel: 'sz1', code: '399001'},
    {name: '创业板指', channel: 'sz1', code: '399006'}
  ];

  function parseSnapshot(text, feed) {
    let payload;
    try { payload = JSON.parse(String(text)); } catch { return null; }
    if (!Array.isArray(payload?.snap)) return null;
    const date = String(payload.date ?? '');
    const time = String(payload.time ?? '');
    if (!/^20\d{6}$/.test(date) || !/^\d{1,6}$/.test(time)) return null;
    const [name, prevClose, , high, low, last, change, changePercent] = payload.snap;
    if (name !== feed.name || ![prevClose, high, low, last, change, changePercent].every(Number.isFinite)) return null;
    if (prevClose <= 0 || high < low || last > high + 0.05 || last < low - 0.05) return null;
    if (Math.abs(last - prevClose - change) > 0.05 || Math.abs(change / prevClose * 100 - changePercent) > 0.05) return null;

    const clock = time.padStart(6, '0');
    const asOf = `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)} ${clock.slice(0, 2)}:${clock.slice(2, 4)}:${clock.slice(4)}`;
    const instant = timestamp(asOf);
    if (!Number.isFinite(instant) || shanghaiTime(instant) !== asOf) return null;
    return {name, code: feed.code, prevClose, last, change, changePercent, asOf};
  }

  const timestamp = asOf => Date.parse(`${String(asOf).replace(' ', 'T')}+08:00`);
  const shanghaiTime = instant => new Date(instant + 8 * 3600_000).toISOString().slice(0, 19).replace('T', ' ');
  const sessionMinutes = value => Number(value.slice(11, 13)) * 60 + Number(value.slice(14, 16));

  function snapshotIssue(quotes, now = Date.now()) {
    if (!Array.isArray(quotes) || quotes.length !== indexFeeds.length ||
        quotes.some((quote, i) => quote?.code !== indexFeeds[i].code || typeof quote.asOf !== 'string')) return '三项指数的行情尚未齐备。';
    const current = shanghaiTime(now);
    if (quotes.some(quote => quote.asOf.slice(0, 10) !== current.slice(0, 10))) return '行情中包含非当日快照。';

    const times = quotes.map(quote => timestamp(quote.asOf));
    const oldest = Math.min(...times);
    const latest = Math.max(...times);
    if (!times.every(Number.isFinite) || latest > now + 60_000) return '行情时间异常。';
    if (latest - oldest > 5 * 60_000) return '指数快照相差超过五分钟。';

    const minute = sessionMinutes(current);
    const trading = (minute >= 570 && minute < 690) || (minute >= 780 && minute < 900);
    if (trading && now - oldest > 5 * 60_000) return '交易时段的指数快照已超过五分钟。';
    if (minute >= 690 && minute < 780 && sessionMinutes(shanghaiTime(oldest)) < 685) return '尚未取得接近午间休市的指数快照。';
    if (minute >= 900 && sessionMinutes(shanghaiTime(oldest)) < 895) return '尚未取得接近收盘的指数快照。';
    return '';
  }

  function marketMood(quotes) {
    const pcts = quotes.map(quote => Number(quote.changePercent));
    const average = pcts.reduce((sum, pct) => sum + pct, 0) / pcts.length;
    const up = pcts.filter(pct => pct > 0.05).length;
    const down = pcts.filter(pct => pct < -0.05).length;
    const tone = (mood, label, rule) => ({mood, label, rule, average});
    if (average >= 0.3) return tone('good', '暖', '平均涨幅达到 0.30%');
    if (up >= 2 && average > 0) return tone('good', '暖', '至少两项指数上涨超过 0.05%，且平均涨跌幅为正');
    if (average <= -0.3) return tone('bad', '冷', '平均涨跌幅低于或等于 −0.30%');
    if (down >= 2 && average < 0) return tone('bad', '冷', '至少两项指数下跌超过 0.05%，且平均涨跌幅为负');
    return tone('uncertain', '平', '未达到偏暖或偏冷的条件');
  }

  function marketOverview(quotes) {
    const changes = quotes.map(quote => Number(quote.changePercent));
    const up = changes.some(change => change > 0);
    const down = changes.some(change => change < 0);
    if (up && down) return '三大指数涨跌分化';
    if (changes.every(change => change > 0)) return '三大指数集体上涨';
    if (changes.every(change => change < 0)) return '三大指数集体下跌';
    if (up) return '三大指数上涨与持平并存';
    if (down) return '三大指数下跌与持平并存';
    return '三大指数均持平';
  }

  function readingSample(sample) {
    const asOf = '2026-11-20 14:00:00';
    const quotes = indexFeeds.map(({name, code}, i) => ({
      name, code, changePercent: [0.2, 0.3, -1.55][i],
      asOf: sample === 'stale' && i === 2 ? '2026-11-19 14:00:00' : asOf
    }));
    return {quotes, now: timestamp(asOf)};
  }

  globalThis.FEIFEI_MARKET = {indexFeeds, parseSnapshot, snapshotIssue, marketMood, marketOverview, readingSample, shanghaiTime};
})();
