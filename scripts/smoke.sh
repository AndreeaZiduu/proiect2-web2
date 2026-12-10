#!/usr/bin/env bash
set -euo pipefail

exec python3 - "$@" <<'PY'
import http.cookiejar
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def client():
    return urllib.request.build_opener(
        NoRedirect(), urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())
    )


def request(opener, path, *, payload=None, headers=None):
    data = json.dumps(payload).encode() if payload is not None else None
    call = urllib.request.Request(origin + path, data=data, headers=headers or {})
    try:
        with opener.open(call, timeout=5) as response:
            return response.status, response.read()
    except urllib.error.HTTPError as error:
        return error.code, b''
    except OSError:
        return 0, b''


def report(label, passed):
    print(f'{"PASS" if passed else "FAIL"} {label}')
    return passed


def authenticate(account):
    opener = client()
    code, body = request(opener, '/api/csrf')
    if code != 200:
        return False
    token = json.loads(body)['token']
    code, _ = request(
        opener, '/api/login', payload=account,
        headers={'Origin': origin, 'Content-Type': 'application/json', 'X-CSRF-Token': token},
    )
    if code != 200:
        return False
    code, body = request(opener, '/api/me')
    return code == 200 and json.loads(body)['email'] == account['email'].lower()


if len(sys.argv) != 2:
    print('FAIL utilizare: scripts/smoke.sh URL')
    sys.exit(1)

parsed = urllib.parse.urlsplit(sys.argv[1])
if (parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.password
        or parsed.path not in ('', '/') or parsed.query or parsed.fragment):
    print('FAIL furnizează URL-ul HTTPS al aplicației')
    sys.exit(1)
origin = f'{parsed.scheme}://{parsed.netloc}'

anonymous = client()
for attempt in range(5):
    health, _ = request(anonymous, '/health')
    if health == 200:
        break
    if attempt < 4:
        time.sleep(2)

results = [
    report('/health returnează 200', health == 200),
    report('/login returnează 200', request(anonymous, '/login')[0] == 200),
    report('/api/me fără autentificare returnează 401', request(anonymous, '/api/me')[0] == 401),
]

try:
    accounts = json.loads(os.environ.get('SMOKE_ACCOUNTS', '[]'))
    if not isinstance(accounts, list) or not accounts:
        raise ValueError()
    emails = {account['email'].lower() for account in accounts if account['email'].strip()}
    passwords = {account['password'] for account in accounts if account['password']}
    if len(emails) != len(accounts) or len(passwords) != len(accounts):
        raise ValueError()
except (AttributeError, KeyError, TypeError, ValueError):
    results.append(report('conturi de test cu parole distincte', False))
else:
    for number, account in enumerate(accounts, 1):
        try:
            passed = authenticate({'email': account['email'], 'password': account['password']})
        except (KeyError, TypeError, ValueError):
            passed = False
        results.append(report(f'autentificarea contului de test {number}', passed))

sys.exit(0 if all(results) else 1)
PY
