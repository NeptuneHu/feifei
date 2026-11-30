"""Publish only a validated automatic digest; never replace an existing dated issue."""
import json
import sys
from pathlib import Path
from datetime import date
from brief_store import publish_brief

ROOT = Path(__file__).resolve().parents[1]
payload = json.load(sys.stdin)
day = date.fromisoformat(payload['date']).isoformat()
if payload.get('source') != 'auto-eastmoney-deepseek' or payload.get('status') != 'published':
    raise ValueError('invalid automatic digest')
if not 1 <= len(payload['editions']['daily']['digest']) <= 20:
    raise ValueError('invalid digest count')
publish_brief(payload, ROOT / 'data', ROOT / 'public/data', replace_existing=False)
