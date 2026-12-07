// Service VPS autonome (server/studio-server.ts), lancé pour de vrai avec un faux Claude : node scripts/server.test.ts
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, existsSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const repo = join(import.meta.dirname, '..');
const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'studio-server-test-')));
const state = join(tmp, 'state'), root = join(tmp, 'root'), home = join(tmp, 'home'), fake = join(tmp, 'claude'), argsLog = join(tmp, 'args.jsonl');
for (const d of [root, home]) execFileSync('mkdir', ['-p', d]);

// Faux Claude Code : note ses arguments et la consigne reçue sur stdin, puis émet du stream-json.
writeFileSync(fake, `#!${process.execPath}
const { appendFileSync, mkdirSync, realpathSync } = require('node:fs');
const { join } = require('node:path');
const { randomUUID } = require('node:crypto');
const args = process.argv.slice(2);
if (args[0] === '--version') { console.log('9.9.9 (Claude Code)'); process.exit(0); }
if (args[0] === 'auth') { console.log(JSON.stringify({ loggedIn: true, authMethod: 'test', subscriptionType: 'max' })); process.exit(0); }
process.on('SIGTERM', () => process.exit(0));
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', c => { input += c; });
process.stdin.on('end', () => {
  const cwd = realpathSync(process.cwd());
  appendFileSync(${JSON.stringify(argsLog)}, JSON.stringify({ args, stdin: input, cwd }) + '\\n');
  const out = o => console.log(JSON.stringify(o));
  const r = args.indexOf('--resume');
  const sid = r >= 0 ? args[r + 1] : randomUUID();
  // Comme le vrai : une transcription <home>/.claude/projects/<cwd encodé>/<session>.jsonl, d'où le serveur relit le cwd.
  const dir = join(${JSON.stringify(join(home, '.claude'))}, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'));
  mkdirSync(dir, { recursive: true });
  appendFileSync(join(dir, sid + '.jsonl'), JSON.stringify({ type: 'user', cwd, sessionId: sid, timestamp: new Date().toISOString(), message: { role: 'user', content: input } }) + '\\n');
  out({ type: 'system', subtype: 'init', session_id: sid, cwd });
  const finish = () => {
    out({ type: 'assistant', message: { content: [{ type: 'text', text: 'Je regarde.' }, { type: 'tool_use', name: 'Read', input: { file_path: 'README.md' } }] } });
    out({ type: 'result', result: 'fini', total_cost_usd: 0.01, is_error: false });
  };
  if (input.includes('lent')) setTimeout(finish, 2500); else finish();
});
`);
chmodSync(fake, 0o755);

const port: number = await new Promise(done => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => done(p)); }); });
const env = { PATH: process.env.PATH ?? '', HOME: home, STUDIO_STATE: state, STUDIO_ROOT: root, STUDIO_PORT: String(port), STUDIO_CLAUDE: fake, STUDIO_NAME: 'testeur', STUDIO_MAX: '2' };
const origin = `http://127.0.0.1:${port}`;

let journal = '';
const server = spawn(process.execPath, [join(repo, 'server/studio-server.ts')], { cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'] });
server.stdout.on('data', (c: Buffer) => { journal += c; });
server.stderr.on('data', (c: Buffer) => { journal += c; });

interface Res { status: number; headers: Record<string, string | string[] | undefined>; body: string }
/** Requête brute : pas de normalisation du chemin, Host et en-têtes libres. */
function call(method: string, path: string, headers: Record<string, string> = {}, body?: string): Promise<Res> {
  return new Promise((done, fail) => {
    const req = request({ host: '127.0.0.1', port, method, path, headers: { Host: `127.0.0.1:${port}`, ...headers } }, res => {
      let b = ''; res.setEncoding('utf8'); res.on('data', c => { b += c; });
      res.on('end', () => done({ status: res.statusCode ?? 0, headers: res.headers, body: b }));
    });
    req.on('error', fail); req.end(body);
  });
}
const post = (path: string, data: unknown, over: Record<string, string | null> = {}): Promise<Res> => {
  const h: Record<string, string | null> = { Origin: origin, 'X-Studio': '1', 'Content-Type': 'application/json', ...over };
  return call('POST', path, Object.fromEntries(Object.entries(h).filter((e): e is [string, string] => e[1] !== null)), JSON.stringify(data));
};
const code = (): string => {
  const out = execFileSync(process.execPath, [join(repo, 'server/studio-server.ts'), 'code'], { cwd: repo, env, encoding: 'utf8' });
  const m = out.match(/[0-9A-Z]{5}(?:-[0-9A-Z]{5}){3}/); assert.ok(m, out); return m[0];
};
const sleep = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));
let cookie = '';
const rpc = (type: string, action: string, params: Record<string, unknown> = {}, c = cookie): Promise<Res> => post('/api/rpc', { type, action, params }, c ? { Cookie: c } : {});
const j = (r: Res): Record<string, any> => JSON.parse(r.body);

let failed = 0, passed = 0;
async function check(name: string, fn: () => Promise<void> | void): Promise<void> {
  try { await fn(); passed++; console.log(`  ok   ${name}`); }
  catch (e) { failed++; console.log(`  FAIL ${name}\n${String((e as Error).message).split('\n').slice(0, 3).join('\n')}`); }
}

try {
  for (let i = 0; i < 100 && !journal.includes('hôtes servis'); i++) await sleep(100);
  assert.ok(journal.includes('hôtes servis'), `serveur non démarré : ${journal}`);

  await check('hôte inconnu : 421', async () => {
    assert.equal((await call('GET', '/api/hello', { Host: 'evil.example' })).status, 421);
  });
  await check('GET / sans cookie, Accept html : 302 /pair', async () => {
    const r = await call('GET', '/', { Accept: 'text/html' });
    assert.equal(r.status, 302); assert.equal(r.headers.location, '/pair');
  });
  await check('fichier de dist sans cookie : 401', async () => {
    assert.equal((await call('GET', '/sw.js')).status, 401);
  });
  await check('/pair, /pair.css, /pair.js sans cookie, avec CSP', async () => {
    for (const [p, type] of [['/pair', 'text/html'], ['/pair.css', 'text/css'], ['/pair.js', 'text/javascript']] as const) {
      const r = await call('GET', p);
      assert.equal(r.status, 200, p); assert.ok(String(r.headers['content-type']).startsWith(type), p);
      assert.match(String(r.headers['content-security-policy']), /default-src 'none'; script-src 'self'; style-src 'self'/, p);
    }
  });
  await check('/api/hello : paired false', async () => {
    const r = await call('GET', '/api/hello'); assert.equal(r.status, 200);
    assert.deepEqual(j(r), { ok: true, name: 'testeur', paired: false });
  });

  await check('/api/pair : requêtes mal formées : 403', async () => {
    const good = code().replace(/-/g, '');
    const body = { code: good, name: 'test' };
    assert.equal((await post('/api/pair', body, { Origin: null })).status, 403);
    assert.equal((await post('/api/pair', body, { Origin: 'http://evil.example' })).status, 403);
    assert.equal((await post('/api/pair', body, { 'X-Studio': null })).status, 403);
    assert.equal((await post('/api/pair', body, { 'Content-Type': 'text/plain' })).status, 403);
    // Aucune de ces requêtes n'a consommé d'essai : le bon code marche encore plus loin (voir ci-dessous).
  });
  await check('/api/pair : 5 mauvais codes brûlent le code, le bon est refusé', async () => {
    const good = code();
    for (let i = 0; i < 5; i++) { const r = await post('/api/pair', { code: 'AAAAA-AAAAA-AAAAA-AAAAA', name: 'x' }); assert.equal(r.status, 403); }
    const r = await post('/api/pair', { code: good, name: 'x' });
    assert.equal(r.status, 403); assert.equal(r.headers['set-cookie'], undefined);
  });
  await check('/api/pair : bon code : 200 + cookie, puis code rejoué : 403', async () => {
    const good = code();
    const r = await post('/api/pair', { code: good, name: 'Navigateur de test' });
    assert.equal(r.status, 200); assert.deepEqual(j(r), { ok: true });
    const sc = String([r.headers['set-cookie']].flat()[0]);
    for (const a of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']) assert.ok(sc.split('; ').includes(a), `${a} dans ${sc.replace(/=.*?;/, '=…;')}`);
    assert.match(sc, /^__Host-studio=[a-f0-9]{16}\.[A-Za-z0-9_-]{43};/);
    assert.ok(!sc.includes('Domain'));
    cookie = sc.split(';')[0]!;
    assert.equal((await post('/api/pair', { code: good, name: 'x' })).status, 403);
  });
  await check('/api/hello avec cookie : paired true', async () => {
    assert.equal(j(await call('GET', '/api/hello', { Cookie: cookie })).paired, true);
  });

  await check('rpc sans cookie : 401', async () => { assert.equal((await rpc('claude', 'status', {}, '')).status, 401); });
  await check('rpc avec cookie falsifié : 401', async () => {
    const fakeCookie = cookie.replace(/\.[A-Za-z0-9_-]{43}$/, '.' + 'A'.repeat(43));
    assert.notEqual(fakeCookie, cookie);
    assert.equal((await rpc('claude', 'status', {}, fakeCookie)).status, 401);
  });
  await check('rpc claude.status : installed true', async () => {
    const r = j(await rpc('claude', 'status'));
    assert.equal(r.ok, true); assert.equal(r.installed, true); assert.equal(r.version, '9.9.9'); assert.equal(r.loggedIn, true);
  });
  await check('system.stats : deux pourcentages, rien d’autre', async () => {
    const r = j(await rpc('system', 'stats')) as Record<string, unknown>;
    assert.equal(r.ok, true);
    assert.ok(typeof r.cpu === 'number' && r.cpu >= 0 && r.cpu <= 100);
    assert.deepEqual(Object.keys(r).filter(k => !['ok', 'cpu', 'gpu'].includes(k)), []);
  });
  await check('rpc hors liste : ok false', async () => {
    assert.equal(j(await rpc('fs', 'read', { path: '/etc/passwd' })).ok, false);
    assert.equal(j(await rpc('agent', 'publish', { project: 'p1' })).ok, false);
  });
  await check('project.info : chemin sous STUDIO_ROOT ; "../x" refusé', async () => {
    const r = j(await rpc('project', 'info', { project: 'p1' }));
    assert.equal(r.ok, true); assert.ok(r.path.startsWith(root + '/'), r.path);
    assert.equal(j(await rpc('project', 'info', { project: '../x' })).ok, false);
    assert.equal(j(await rpc('project', 'info', { project: 'p1', repo: '../../x/y' })).path?.startsWith(root + '/') ?? true, true);
  });

  let runId = '';
  await check('agent.start (read) puis agent.list : done / fini ; agent.run : actions', async () => {
    const r = j(await rpc('agent', 'start', { project: 'p1', prompt: 'bonjour', mode: 'read' }));
    assert.equal(r.ok, true, JSON.stringify(r)); assert.ok(r.session, 'session'); runId = r.run;
    let list: Record<string, any>[] = [];
    for (let i = 0; i < 50; i++) { list = j(await rpc('agent', 'list', { project: 'p1' })).runs; if (list[0]?.status === 'done') break; await sleep(100); }
    assert.equal(list[0]?.status, 'done'); assert.equal(list[0]?.result, 'fini');
    const run = j(await rpc('agent', 'run', { project: 'p1', run: runId }));
    assert.equal(run.ok, true); assert.ok(run.actions.some((a: any) => a.kind === 'text'), 'texte');
    assert.ok(run.actions.some((a: any) => a.kind === 'tool:Read'), 'outil');
  });
  await check('agent.start (edit) : worktree créé', async () => {
    const r = j(await rpc('agent', 'start', { project: 'p1', prompt: 'modifie le titre', mode: 'edit' }));
    assert.equal(r.ok, true, JSON.stringify(r)); assert.match(r.worktree, /^studio-/);
    const dir = join(j(await rpc('project', 'info', { project: 'p1' })).path, '.claude/worktrees');
    assert.ok(readdirSync(dir).some(n => n.startsWith('studio-')), 'dossier de worktree');
    assert.ok(existsSync(join(dir, r.worktree)));
    for (let i = 0; i < 50 && j(await rpc('agent', 'list', { project: 'p1' })).runs.some((x: any) => x.status === 'running'); i++) await sleep(100);
  });
  await check('arguments du faux claude : restrictions, consigne sur stdin', () => {
    const calls = readFileSync(argsLog, 'utf8').trim().split('\n').map(l => JSON.parse(l) as { args: string[]; stdin: string; cwd: string });
    assert.equal(calls.length, 2);
    const stateReal = realpathSync(state);
    for (const c of calls) {
      const a = c.args;
      assert.ok(a.includes('--restricted'));
      assert.equal(a[a.indexOf('--permission-mode') + 1], 'dontAsk');
      const tools = a[a.indexOf('--tools') + 1]!.split(',');
      assert.ok(tools.includes('Read') && !tools.includes('Bash'), tools.join());
      const denied = a.slice(a.indexOf('--disallowedTools') + 1);
      assert.ok(denied.some(d => d.startsWith('Read(') && d.includes(stateReal.slice(1))), 'règle Read sur le dossier d’état');
      assert.ok(!a.some(x => x.includes('bonjour') || x.includes('modifie le titre')), 'consigne dans les arguments');
    }
    assert.equal(calls[0]!.stdin, 'bonjour'); assert.equal(calls[1]!.stdin, 'modifie le titre');
    assert.ok(calls[1]!.args[calls[1]!.args.indexOf('--tools') + 1]!.includes('Write'));
    assert.ok(calls[1]!.cwd.includes('/.claude/worktrees/studio-'));
  });

  // ---- Dossiers, file d'attente, arrêt, course, sessions (le faux claude dort 2,5 s si la consigne contient « lent ») ----
  const calls = (): { args: string[]; stdin: string; cwd: string }[] => existsSync(argsLog) ? readFileSync(argsLog, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
  const list = async (project: string): Promise<Record<string, any>> => j(await rpc('agent', 'list', { project }));
  async function until(what: string, fn: () => Promise<boolean> | boolean, ms = 12000): Promise<void> {
    for (let t = 0; t < ms; t += 50) { if (await fn()) return; await sleep(50); }
    assert.fail(`délai dépassé : ${what}`);
  }
  const finished = (project: string) => until(`${project} terminé`, async () => (await list(project)).runs.every((r: any) => r.status !== 'running' && r.status !== 'starting'));
  const slow = async (project: string, extra: Record<string, unknown> = {}): Promise<Record<string, any>> => j(await rpc('agent', 'start', { project, prompt: 'lent', mode: 'read', ...extra }));

  await check('noms de dossier : « acme/my.repo » -> my-repo ; repo invalide : jamais utilisé', async () => {
    assert.equal(j(await rpc('project', 'info', { project: 'p8', repo: 'acme/my.repo' })).path, join(root, 'my-repo'));
    const p1 = j(await rpc('project', 'info', { project: 'p1' })).path;
    for (const bad of ['../../x/y', 'a/b/c', 'a/..', '/etc/passwd']) {
      assert.equal(j(await rpc('project', 'info', { project: 'p1', repo: bad })).path, p1, bad);
      const r = j(await rpc('project', 'info', { project: 'p10' + bad.length, repo: bad }));
      assert.equal(r.path, join(root, `projet-p10${bad.length}`), bad);
    }
  });
  await check('changement de dépôt pour un même projet : autre dossier', async () => {
    const first = j(await rpc('project', 'info', { project: 'p9', repo: 'acme/x' })).path;
    assert.equal(first, join(root, 'x'));
    execFileSync('mkdir', ['-p', first]);
    const second = j(await rpc('project', 'info', { project: 'p9', repo: 'other/x' })).path;
    assert.notEqual(second, first); assert.ok(second.startsWith(root + '/'), second);
  });

  let sessionQ = '';
  await check('file d’attente : queued, agent.list, agent.unqueue', async () => {
    const r = await slow('q1'); assert.equal(r.ok, true, JSON.stringify(r)); sessionQ = r.session; assert.ok(sessionQ);
    const q = j(await rpc('agent', 'start', { project: 'q1', session: sessionQ, prompt: 'suite' }));
    assert.equal(q.ok, true, JSON.stringify(q)); assert.equal(q.queued, 1);
    const l = await list('q1');
    assert.equal(l.queued.length, 1); assert.equal(l.queued[0].text, 'suite'); assert.equal(l.queued[0].session, sessionQ);
    assert.equal(j(await rpc('agent', 'unqueue', { project: 'q1', queued: l.queued[0].id })).ok, true);
    assert.deepEqual((await list('q1')).queued, []);
  });
  await check('file d’attente : à la fin de l’agent, le serveur relance une reprise (--resume, consigne sur stdin)', async () => {
    const q = j(await rpc('agent', 'start', { project: 'q1', session: sessionQ, prompt: 'suite2' }));
    assert.equal(q.queued, 1, JSON.stringify(q));
    await until('reprise', () => calls().some(c => c.args.includes('--resume')));
    const c = calls().find(x => x.args.includes('--resume'))!;
    assert.equal(c.args[c.args.indexOf('--resume') + 1], sessionQ); assert.equal(c.stdin, 'suite2');
    assert.equal(c.cwd, join(root, 'projet-q1'));
    await finished('q1');
    assert.deepEqual((await list('q1')).queued, []);
  });
  await check('project.sessions / project.session : session du projet seulement', async () => {
    const s = j(await rpc('project', 'sessions', { project: 'q1' }));
    assert.equal(s.ok, true); assert.ok(s.sessions.some((x: any) => x.id === sessionQ), JSON.stringify(s.sessions.map((x: any) => x.id)));
    assert.equal(j(await rpc('project', 'session', { project: 'q1', session: sessionQ })).ok, true);
    assert.equal(j(await rpc('project', 'session', { project: 'p1', session: sessionQ })).ok, false);
  });
  await check('agent.start session + consigne vide : refusé sans file ; accepté avec un message en attente', async () => {
    assert.equal(j(await rpc('agent', 'start', { project: 'q1', session: sessionQ, prompt: '' })).ok, false);
    const r = await slow('q3'); assert.equal(r.ok, true);
    assert.equal(j(await rpc('agent', 'start', { project: 'q3', session: r.session, prompt: 'plus tard' })).queued, 1);
    // L'agent fini, la relance automatique ne part qu'après 1 s : on remet les messages à la main avant.
    await until('agent fini', async () => (await list('q3')).runs[0]?.status === 'done', 6000);
    const go = j(await rpc('agent', 'start', { project: 'q3', session: r.session, prompt: '' }));
    assert.equal(go.ok, true, JSON.stringify(go));
    await until('reprise lancée', () => calls().some(c => c.stdin === 'plus tard'));
    await finished('q3');
  });
  await check('agent.stop : ok, puis status stopped et résultat « Arrêté à ta demande. »', async () => {
    const r = await slow('s1'); assert.equal(r.ok, true);
    assert.equal(j(await rpc('agent', 'stop', { project: 's1', run: r.run })).ok, true);
    await until('stopped', async () => (await list('s1')).runs[0]?.status === 'stopped', 5000);
    assert.equal((await list('s1')).runs[0].result, 'Arrêté à ta demande.');
    assert.equal(j(await rpc('agent', 'stop', { project: 's1', run: r.run })).ok, false);
  });
  await check('course : STUDIO_MAX=2, cinq départs simultanés : au plus 2 acceptés', async () => {
    const rs = await Promise.all([1, 2, 3, 4, 5].map(i => slow('c' + i)));
    const ok = rs.filter(r => r.ok === true);
    assert.equal(ok.length, 2, JSON.stringify(rs.map(r => r.ok)));
    for (const r of rs.filter(r => r.ok !== true)) assert.ok(typeof r.message === 'string' && r.message, JSON.stringify(r));
    for (const r of ok) await rpc('agent', 'stop', { project: r.project, run: r.run });
    for (const i of [1, 2, 3, 4, 5]) await until('c' + i, async () => (await list('c' + i)).runs.every((x: any) => x.status !== 'running' && x.status !== 'starting'), 6000);
  });
  await check('course : deux départs simultanés sur la même session : un seul processus, l’autre en file', async () => {
    const first = j(await rpc('agent', 'start', { project: 'd1', prompt: 'bref', mode: 'read' })); assert.equal(first.ok, true);
    await finished('d1');
    const before = calls().length;
    const [a, b] = await Promise.all([rpc('agent', 'start', { project: 'd1', session: first.session, prompt: 'lent a' }), rpc('agent', 'start', { project: 'd1', session: first.session, prompt: 'b' })].map(p => p.then(j)));
    await sleep(400);
    assert.equal(calls().length, before + 1, 'un seul processus lancé');
    const queuedOne = [a, b].filter(r => r.queued !== undefined && r.run === undefined);
    assert.equal(queuedOne.length, 1, JSON.stringify([a, b])); assert.equal(queuedOne[0].ok, true); assert.ok(queuedOne[0].queued >= 1);
    await until('relance du message en file', () => calls().some(c => c.stdin === 'b'));
    await finished('d1');
  });
  await check('STUDIO_USERS : Host 127.0.0.1 : 421', async () => {
    const p2: number = await new Promise(done => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => done(p)); }); });
    mkdirSync(join(tmp, 'state2'), { recursive: true });
    let out2 = '';
    const s2 = spawn(process.execPath, [join(repo, 'server/studio-server.ts')], { cwd: repo, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...env, STUDIO_PORT: String(p2), STUDIO_STATE: join(tmp, 'state2'), STUDIO_USERS: 'a@x.fr' } });
    s2.stdout.on('data', (c: Buffer) => { out2 += c; }); s2.stderr.on('data', (c: Buffer) => { out2 += c; });
    try {
      await until('second serveur', () => out2.includes('hôtes servis'), 8000);
      const status = await new Promise<number>((done, fail) => { const q = request({ host: '127.0.0.1', port: p2, method: 'GET', path: '/api/hello', headers: { Host: `127.0.0.1:${p2}` } }, res => { res.resume(); done(res.statusCode ?? 0); }); q.on('error', fail); q.end(); });
      assert.equal(status, 421);
    } finally { s2.kill('SIGTERM'); }
  });

  await check('traversée de chemin en GET : jamais 200', async () => {
    for (const p of ['/%2e%2e/%2e%2e/etc/passwd', '/..%2fserver/studio-server.ts', '/%2e%2e%2fserver%2fstudio-server.ts', '/js/..%2f..%2fserver/studio-server.ts']) {
      for (const h of [{ Cookie: cookie }, {}]) {
        const r = await call('GET', p, h);
        assert.ok([400, 401, 404].includes(r.status), `${p} -> ${r.status}`);
        assert.ok(!r.body.includes('createServer'), p);
      }
      assert.ok([400, 404].includes((await call('GET', p, { Cookie: cookie })).status), p);
    }
  });
  await check('app servie avec cookie', async () => {
    const r = await call('GET', '/', { Cookie: cookie, Accept: 'text/html' });
    assert.equal(r.status, 200); assert.match(r.body, /<html[^>]* data-server="testeur"/);
  });
  await check('état sur disque : dossier 700, fichiers 600', () => {
    assert.equal(statSync(state).mode & 0o777, 0o700);
    for (const f of ['devices.json', 'pairing.json', 'projects.json']) assert.equal(statSync(join(state, f)).mode & 0o777, 0o600, f);
  });
  await check('revoke all : rpc refusé (401)', async () => {
    execFileSync(process.execPath, [join(repo, 'server/studio-server.ts'), 'revoke', 'all'], { cwd: repo, env });
    assert.equal((await rpc('claude', 'status')).status, 401);
    assert.equal(j(await call('GET', '/api/hello', { Cookie: cookie })).paired, false);
  });
  await check('journal : ni consigne, ni jeton', () => {
    assert.ok(!journal.includes('bonjour') && !journal.includes('modifie le titre'), 'consigne dans le journal');
    assert.ok(!journal.includes(cookie.split('=')[1]!.split('.')[1]!), 'jeton dans le journal');
  });
} finally {
  server.kill('SIGTERM');
  await sleep(500);
  rmSync(tmp, { recursive: true, force: true });
}

console.log(`server : ${failed ? `${failed} échec(s), ` : ''}${passed} ok`);
if (failed) process.exit(1);
