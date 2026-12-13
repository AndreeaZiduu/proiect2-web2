#!/usr/bin/env bash
# Run only disposable containers. No published ports, host mounts or production network.
set -euo pipefail
image=${1:?Supply the local candidate image ID or tag}
image=$(docker image inspect --format '{{.Id}}' "$image")
docker image inspect postgres:16 >/dev/null
echo "Candidate $image"
db=
web=
cleanup() {
  if [[ -n $web ]]; then docker rm -fv "$web" >/dev/null; fi
  if [[ -n $db ]]; then docker rm -fv "$db" >/dev/null; fi
}
trap cleanup EXIT
trap 'exit 1' INT TERM
db=$(docker run -d --network none --cpus=0.5 --memory=256m --memory-swap=256m \
  --tmpfs /var/lib/postgresql/data:size=128m -e POSTGRES_DB=app_test \
  -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16 -c shared_buffers=32MB)
for attempt in {1..60}; do
  if docker exec "$db" pg_isready -q -h 127.0.0.1 -U postgres -d app_test; then break; fi
  sleep 1
done
docker exec "$db" pg_isready -h 127.0.0.1 -U postgres -d app_test
# Only this namespace's loopback can reach the disposable PostgreSQL instance.
options=(--network "container:$db" --cpus=1 --memory=384m --memory-swap=384m
  -e DATABASE_URL=postgresql://postgres@127.0.0.1:5432/app_test
  -e APP_ORIGIN=http://localhost:3000 -e TRUST_CADDY_PROXY=true)
docker run --rm "${options[@]}" "$image" npm run db:migrate
web=$(docker run -d "${options[@]}" "$image" sh -ec '
  export AUTH_SECRET="$(node -p "require(\"node:crypto\").randomBytes(32).toString(\"hex\")")"
  exec npm start')
echo "Temporary web container $web"
docker exec -i "$web" node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { randomBytes, scryptSync } from 'node:crypto';
import { existsSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { connectDatabase } from './server/database.js';
import { hashPassword } from './server/credentials.js';
for (const name of ['app', 'authorization', 'subscriptions']) await import('./server/' + name + '.js');
assert.notEqual(process.getuid(), 0);
assert(existsSync('scripts/create-account.js') && !existsSync('scripts/assign-test-role.js'));
const base = 'http://127.0.0.1:3000';
for (let i = 0; i < 60; i++) {
  if (await fetch(base + '/health').then(r => r.ok, () => false)) break;
  await wait(500);
}
assert.equal((await fetch(base + '/health')).status, 200);
assert.equal((await fetch(base + '/login')).status, 200);
const csrf = await fetch(base + '/api/csrf');
const cookie = response => response.headers.get('set-cookie').split(';')[0];
const headers = { origin: process.env.APP_ORIGIN, cookie: cookie(csrf),
  'content-type': 'application/json', 'x-csrf-token': (await csrf.json()).token };
let ip = 0;
const post = (path, data) => fetch(base + '/api/' + path, { method: 'POST',
  headers: { ...headers, 'x-forwarded-for': '192.0.2.' + (++ip) }, body: JSON.stringify(data) });
const read = () => fetch(base + '/api/me/roles', { headers });
const id = () => randomBytes(24).toString('hex');
const db = connectDatabase(process.env.DATABASE_URL);
const password = id();
const salt = randomBytes(16);
const old = 'scrypt-v2$' + Buffer.concat([salt, scryptSync(password, salt, 64,
  { N: 16384, r: 8, p: 5 })]).toString('hex');
const email = id() + '@example.test';
const user = await db.account.create({ data: { email, passwordHash: old,
  roles: { create: [{ role: 'MEMBER' }, { role: 'INSTRUCTOR' }] } } });
assert.equal((await read()).status, 401);
assert.equal((await post('login', { email, password: id() })).status, 401);
const login = await post('login', { email, password });
assert.equal(login.status, 200);
assert((await db.account.findUniqueOrThrow({ where: { email } })).passwordHash.startsWith('$argon2id$'));
headers.cookie += '; ' + cookie(login);
assert.deepEqual(await (await read()).json(), { roles: ['MEMBER', 'INSTRUCTOR'], activeRole: null });
const select = role => post('me/active-role', { role });
assert.equal((await select('MANAGER')).status, 403);
for (const role of ['MEMBER', 'INSTRUCTOR']) {
  assert.equal((await select(role)).status, 200);
  assert.equal((await (await read()).json()).activeRole, role);
}
await db.accountRole.deleteMany({ where: { accountId: user.id, role: 'INSTRUCTOR' } });
assert.equal((await (await read()).json()).activeRole, null);
assert.equal((await select('INSTRUCTOR')).status, 403);
assert.equal((await post('logout', {})).status, 204);
assert.equal((await read()).status, 401);
assert.equal((await post('login', { email, password })).status, 200);
console.log('PASS modules, health, login, upgrade, switch, revocation, logout');
for (const passwordHash of [await hashPassword(password), old]) {
  for (const n of [1, 2, 4, 8, 16, 32]) {
    const data = Array.from({ length: n }, () => ({ email: id() + '@example.test', passwordHash }));
    await db.account.createMany({ data });
    const start = performance.now();
    const results = await Promise.all(data.map(({ email }) => post('login', { email, password })));
    for (const r of results) {
      if (r.status === 429) assert((await r.json()).error.includes('ocupată'));
      else assert.equal(r.status, 200);
    }
    const ok = results.filter(r => r.ok).length;
    assert(ok >= Math.min(4, n));
    console.log(passwordHash === old ? 'upgrade' : 'argon', n, 'OK', ok, '429', n - ok,
      Math.round(performance.now() - start), 'ms');
  }
}
assert.equal((await post('login', { email, password })).status, 200);
await db.$disconnect();
JS
for container in "$db" "$web"; do
  docker inspect --format '{{.Name}} running={{.State.Running}} OOM={{.State.OOMKilled}}' "$container"
  docker exec "$container" sh -c 'if test -r /sys/fs/cgroup/memory.peak; then
    echo "Peak bytes: $(cat /sys/fs/cgroup/memory.peak)"
    grep "^oom_kill 0$" /sys/fs/cgroup/memory.events
  fi'
done
