// Run: node --test scripts/db.test.cjs
// Never connects to a database: `check` reads files only, and `try` and `backup` run with a fake
// psql and pg_dump first on PATH and an empty HOME (no ~/.pgpass).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const DB_SH = path.join(ROOT, 'scripts', 'db.sh');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'mahi-db-sh-'));
}

/** A folder holding fake psql and pg_dump: psql copies what it is sent to $FAKE_OUT. */
function fakeBin(dir) {
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'psql'), '#!/bin/sh\ncat > "$FAKE_OUT"\n', { mode: 0o755 });
  fs.writeFileSync(
    path.join(bin, 'pg_dump'),
    '#!/bin/sh\nwhile [ $# -gt 0 ]; do [ "$1" = -f ] && { echo dump > "$2"; }; shift; done\n',
    { mode: 0o755 }
  );
  return bin;
}

function run(script, args, dir) {
  const bin = fakeBin(dir);
  const fakeOut = path.join(dir, 'sent.sql');
  const r = spawnSync('bash', ['-c', 'umask 022; exec "$0" "$@"', script, ...args], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, HOME: dir, FAKE_OUT: fakeOut },
  });
  const sent = fs.existsSync(fakeOut) ? fs.readFileSync(fakeOut, 'utf8') : null;
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, sent };
}

function sqlFile(dir, name, body) {
  const f = path.join(dir, name);
  fs.writeFileSync(f, body);
  return f;
}

const GOOD = `-- A migration with plpgsql bodies: their end; lines are inside dollar quotes.
begin;
create or replace function public.f() returns int
language plpgsql security definer set search_path = '' as $$
begin
  if true then
    return 1;
  end if;
end;
$$;
create function public.g() returns void language plpgsql as $function$
begin
  perform 1; -- a $$ inside another tag is just text
end;
$function$;
alter table public.t add constraint c check (v ~ '^\\d+\\.\\d+$');
select E'it\\'s; end;', 'don''t; commit;', "odd;""name";
/* a comment; commit; */
select case when true then 1
  else 0
end;
savepoint s;
rollback to savepoint s;
commit;
`;

test('a valid migration passes, plpgsql end; lines and all', () => {
  const dir = tmpDir();
  const r = run(DB_SH, ['check', sqlFile(dir, 'good.sql', GOOD)], dir);
  assert.strictEqual(r.status, 0, r.stderr);
});

test('every migration, test and rollback in the repo passes', () => {
  const dir = tmpDir();
  const files = ['migrations', 'tests', 'rollbacks'].flatMap((d) =>
    fs
      .readdirSync(path.join(ROOT, 'supabase', d))
      .filter((f) => f.endsWith('.sql'))
      .map((f) => path.join(ROOT, 'supabase', d, f))
  );
  assert.ok(files.length > 50);
  const r = run(DB_SH, ['check', ...files], dir);
  assert.strictEqual(r.status, 0, r.stderr);
});

const REFUSED = [
  ['end;', /line 3/],
  ['END ;', /line 3/],
  ['abort;', /line 3/],
  ['commit and chain;', /line 3/],
  ['rollback and chain;', /line 3/],
  ['select 1; commit;', /line 3/],
  ['select 1;\nrollback\n;', /line 4/],
  ["prepare transaction 'x';", /line 3/],
  ['\\c postgres', /line 3/],
  ['\\! ls', /line 3/],
  ['\\i other.sql', /line 3/],
  ['select 1; \\gexec', /line 3/],
  ['select $$ never closed;', /not closed/],
];

for (const [line, where] of REFUSED) {
  test(`refuses a top-level ${JSON.stringify(line)}, naming the file and line`, () => {
    const dir = tmpDir();
    const f = sqlFile(dir, 'bad.sql', `-- x\nselect 1;\n${line}\nselect 2;\n`);
    const r = run(DB_SH, ['check', f], dir);
    assert.strictEqual(r.status, 1);
    assert.match(r.stderr, /bad\.sql/);
    assert.match(r.stderr, where);
  });
}

test('try refuses before connecting', () => {
  const dir = tmpDir();
  const good = sqlFile(dir, 'good.sql', GOOD);
  const bad = sqlFile(dir, 'bad.sql', 'select 1;\nend;\n');
  const r = run(DB_SH, ['try', good, bad], dir);
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /bad\.sql.*line 2/);
  assert.strictEqual(r.sent, null, 'psql was started');
});

test('try still sends the files as before: one transaction, plain begin/commit lines removed', () => {
  const dir = tmpDir();
  fs.mkdirSync(path.join(dir, 'tests'));
  const mig = sqlFile(dir, 'm.sql', 'begin;\ncreate table x (id int);\ncommit;\n');
  const t = sqlFile(dir, 'tests/x_test.sql', 'BEGIN;\nselect plan(1);\nROLLBACK;\n');
  const r = run(DB_SH, ['try', mig, t], dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(
    r.sent,
    'begin;\ncreate table x (id int);\n\nsavepoint t1;\nselect plan(1);\n\nrollback to savepoint t1;\nrollback;\n'
  );
});

test('backup files are private to the owner', () => {
  const dir = tmpDir();
  fs.mkdirSync(path.join(dir, 'scripts'));
  const copy = path.join(dir, 'scripts', 'db.sh');
  fs.copyFileSync(DB_SH, copy);
  fs.chmodSync(copy, 0o755);
  const r = run(copy, ['backup'], dir);
  assert.strictEqual(r.status, 0, r.stderr);
  const backups = path.join(dir, 'supabase', 'backups');
  const files = fs.readdirSync(backups);
  assert.strictEqual(files.length, 2);
  for (const f of files) {
    assert.strictEqual((fs.statSync(path.join(backups, f)).mode & 0o777).toString(8), '600', f);
  }
});

// push: a fake `supabase` first on PATH writes the arguments and environment it was started with.
const PGPASS_LINE = 'aws-1-eu-west-2.pooler.supabase.com:5432:postgres:postgres.pzepodsppqtvptzmwxzs:s3cr%t:pw';

function pushSetup({ pgpass = PGPASS_LINE, pgpassMode = 0o600, backupAgeMinutes = 5, backupParts = { schema: 'dump', data: 'dump' } } = {}) {
  const dir = tmpDir();
  fs.mkdirSync(path.join(dir, 'scripts'));
  const copy = path.join(dir, 'scripts', 'db.sh');
  fs.copyFileSync(DB_SH, copy);
  fs.chmodSync(copy, 0o755);
  if (pgpass !== null) {
    fs.writeFileSync(path.join(dir, '.pgpass'), pgpass + '\n');
    fs.chmodSync(path.join(dir, '.pgpass'), pgpassMode);
  }
  if (backupAgeMinutes !== null) {
    const backups = path.join(dir, 'supabase', 'backups');
    fs.mkdirSync(backups, { recursive: true });
    const t = new Date(Date.now() - backupAgeMinutes * 60000);
    for (const [part, body] of Object.entries(backupParts)) {
      const f = path.join(backups, `20990101000000_${part}.sql`);
      fs.writeFileSync(f, body);
      fs.utimesSync(f, t, t);
    }
  }
  return { dir, copy };
}

function push(args, opts) {
  const { dir, copy } = pushSetup(opts);
  const bin = path.join(dir, 'fakebin');
  fs.mkdirSync(bin);
  const argvOut = path.join(dir, 'argv.txt');
  const envOut = path.join(dir, 'env.txt');
  fs.writeFileSync(
    path.join(bin, 'supabase'),
    `#!/bin/sh\nprintf '%s\\n' "$@" > "${argvOut}"\nenv > "${envOut}"\n`,
    { mode: 0o755 }
  );
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, HOME: dir };
  delete env.PGPASSWORD;
  const r = spawnSync(copy, ['push', ...args], { encoding: 'utf8', env });
  const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null);
  return { status: r.status, stderr: r.stderr, argv: read(argvOut), env: read(envOut) };
}

test('push keeps the password off the command line and out of the environment', () => {
  const r = push([]);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.ok(r.argv, 'supabase was not started');
  for (const secret of ['s3cr%t:pw', 's3cr', encodeURIComponent('s3cr%t:pw')]) {
    assert.ok(!r.argv.includes(secret), `password in argv: ${r.argv}`);
    assert.ok(!r.env.includes(secret), 'password in the environment');
  }
  // The database tool reads ~/.pgpass itself for an address without a password.
  assert.match(r.argv, /^--remote=postgresql:\/\/postgres\.pzepodsppqtvptzmwxzs@aws-1-eu-west-2\.pooler\.supabase\.com:5432\/postgres$/m);
});

test('push passes its other arguments on', () => {
  const r = push(['--include-all']);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.argv, /^--include-all$/m);
});

test('push is refused without a backup under 60 minutes old', () => {
  for (const backupAgeMinutes of [null, 61]) {
    const r = push([], { backupAgeMinutes });
    assert.strictEqual(r.status, 1, `backup age ${backupAgeMinutes}`);
    assert.match(r.stderr, /backup/i);
    assert.strictEqual(r.argv, null, 'supabase was started');
  }
});

test('push is refused when the backup is missing its schema or data half, or one is empty', () => {
  for (const backupParts of [{ schema: 'dump' }, { data: 'dump' }, { schema: 'dump', data: '' }, { schema: '', data: 'dump' }]) {
    const r = push([], { backupParts });
    assert.strictEqual(r.status, 1, JSON.stringify(backupParts));
    assert.match(r.stderr, /backup/i);
    assert.strictEqual(r.argv, null, 'supabase was started');
  }
});

test('a dry run needs no backup', () => {
  const r = push(['--dry-run'], { backupAgeMinutes: null });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.argv, /^--dry-run$/m);
});

test('push is refused without the ~/.pgpass line, or when others can read the file', () => {
  const missing = push([], { pgpass: null });
  assert.strictEqual(missing.status, 1);
  assert.match(missing.stderr, /pgpass/);
  assert.strictEqual(missing.argv, null);
  const other = push([], { pgpass: 'localhost:5432:postgres:postgres:x' });
  assert.strictEqual(other.status, 1);
  assert.strictEqual(other.argv, null);
  const open = push([], { pgpassMode: 0o644 });
  assert.strictEqual(open.status, 1);
  assert.match(open.stderr, /chmod 600/);
  assert.strictEqual(open.argv, null);
});
