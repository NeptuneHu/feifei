"""Export only already-public dated issues as SQL. Never read account files or secrets."""
import json
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CST = timezone(timedelta(hours=8))
def sql(value):
    if value is None: return 'NULL'
    if isinstance(value, int): return str(value)
    return "'" + str(value).replace("'", "''") + "'"

def main():
    issues = json.loads((ROOT / 'public/data/archive.json').read_text(encoding='utf-8'))
    print('-- Seed from public archive only; existing database rows are preserved.')
    for payload in issues:
        if payload.get('status') != 'published': continue
        day = date.fromisoformat(payload['date'])
        generated = datetime.fromisoformat(payload['generatedAt'])
        if generated.tzinfo is None: raise ValueError('missing time zone')
        source = payload.get('source', 'legacy')
        start = end = None
        if source == 'auto-eastmoney-deepseek':
            cutoff = datetime.combine(day, datetime.min.time(), CST) + timedelta(hours=14)
            end = int(cutoff.timestamp() * 1000); start = end - 86400000
        values = [day.isoformat(),source,start,end,int(generated.timestamp()*1000),json.dumps(payload,ensure_ascii=False,separators=(',',':'))]
        print('INSERT INTO daily_issues(issue_date,source_kind,window_start,window_end,generated_at,payload_json) VALUES ('+', '.join(map(sql,values))+') ON CONFLICT(issue_date) DO NOTHING;')
if __name__ == '__main__': main()
