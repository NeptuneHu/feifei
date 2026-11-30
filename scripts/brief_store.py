"""Publish the latest sourced issue and preserve previous issues by publication date."""
import json
import fcntl
import tempfile
from datetime import date
from pathlib import Path


def _day(payload):
    if payload.get('status') != 'published' or not payload.get('editions'):
        raise ValueError('不是已发布的简报')
    return date.fromisoformat(str(payload.get('date') or payload.get('generatedAt', ''))[:10]).isoformat()


def _js(symbol, value):
    encoded = json.dumps(value, ensure_ascii=False).replace('<', '\\u003c').replace('>', '\\u003e').replace('&', '\\u0026').replace('\u2028', '\\u2028').replace('\u2029', '\\u2029')
    return f'window.{symbol} = {encoded};\n'


def _write(path, body):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=path.parent, delete=False) as temp:
        temp.write(body)
        temporary = Path(temp.name)
    temporary.replace(path)


def publish_brief(payload, target, public_target=None, replace_existing=True):
    target = Path(target)
    target.mkdir(parents=True, exist_ok=True)
    lock_dir = target / 'cache'
    lock_dir.mkdir(exist_ok=True)
    with (lock_dir / 'publish-brief.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        return _publish(payload, target, public_target, replace_existing)


def _publish(payload, target, public_target, replace_existing):
    issues = target / 'issues'
    day = _day(payload)
    previous = target / 'brief.json'
    if previous.exists():
        old = json.loads(previous.read_text(encoding='utf-8'))
        try:
            old_day = _day(old)
            saved = issues / f'{old_day}.json'
            if not saved.exists():
                _write(saved, json.dumps(old, ensure_ascii=False, indent=2) + '\n')
        except ValueError:
            pass
    destination = issues / f'{day}.json'
    if replace_existing or not destination.exists():
        _write(destination, json.dumps(payload, ensure_ascii=False, indent=2) + '\n')
    archive = [json.loads(p.read_text(encoding='utf-8')) for p in sorted(issues.glob('*.json'), reverse=True)]
    latest = archive[0]
    brief_js = _js('FEIFEI_BRIEF', latest)
    archive_js = _js('FEIFEI_ARCHIVE', archive)
    _write(target / 'brief.json', json.dumps(latest, ensure_ascii=False, indent=2) + '\n')
    for folder in [target] + ([Path(public_target)] if public_target is not None else []):
        _write(folder / 'brief.js', brief_js)
        _write(folder / 'archive.js', archive_js)
        _write(folder / 'archive.json', json.dumps(archive, ensure_ascii=False))
