import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DEPLOY_SCRIPT = join(ROOT, 'scripts', 'deploy.sh');

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    ...options,
  });
  return result;
}

function git(cwd, args) {
  const result = run('git', args, { cwd });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout.trim();
}

function writeExecutable(path, contents) {
  writeFileSync(path, contents);
  chmodSync(path, 0o755);
}

describe('scripts/deploy.sh', () => {
  let work;
  let origin;
  let app;
  let stubBin;
  let envFile;

  before(() => {
    work = mkdtempSync(join(tmpdir(), 'sayer-deploy-'));
    origin = join(work, 'origin.git');
    app = join(work, 'app');
    stubBin = join(work, 'bin');
    mkdirSync(stubBin);

    git(work, ['init', '--bare', origin]);
    git(work, ['clone', origin, app]);
    git(app, ['checkout', '-b', 'main']);
    git(app, ['config', 'user.name', 'Deploy Test']);
    git(app, ['config', 'user.email', 'deploy-test@example.com']);

    mkdirSync(join(app, 'scripts'));
    cpSync(DEPLOY_SCRIPT, join(app, 'scripts', 'deploy.sh'));
    chmodSync(join(app, 'scripts', 'deploy.sh'), 0o755);

    writeFileSync(
      join(app, 'package.json'),
      JSON.stringify({
        name: 'deploy-fixture',
        private: true,
        scripts: { test: 'node -e "process.exit(0)"' },
      }),
    );
    writeFileSync(
      join(app, 'package-lock.json'),
      JSON.stringify({
        name: 'deploy-fixture',
        lockfileVersion: 3,
        requires: true,
        packages: { '': { name: 'deploy-fixture' } },
      }),
    );
    writeFileSync(join(app, 'README.md'), 'fixture\n');
    git(app, ['add', 'scripts/deploy.sh', 'package.json', 'package-lock.json', 'README.md']);
    git(app, ['commit', '-m', 'initial']);
    git(app, ['push', '-u', 'origin', 'main']);

    envFile = join(app, '.env');
    writeFileSync(
      envFile,
      'DISCORD_TOKEN=test-token-value\nWATCH_USER_IDS=111111111111111111,222222222222222222\n',
    );

    writeExecutable(
      join(stubBin, 'systemctl'),
      `#!/bin/sh
echo "$@" >> "${join(work, 'systemctl.log')}"
case "$1" in
  restart) exit 0 ;;
  is-active) exit 0 ;;
  *) exit 0 ;;
esac
`,
    );
    writeExecutable(join(stubBin, 'sudo'), '#!/bin/sh\nshift\nexec "$@"\n');
  });

  after(() => {
    rmSync(work, { recursive: true, force: true });
  });

  function deploy(extraEnv = {}, extraPath = stubBin, args = []) {
    return run('bash', [join(app, 'scripts', 'deploy.sh'), ...args], {
      cwd: app,
      env: {
        ...process.env,
        PATH: `${extraPath}:${process.env.PATH}`,
        DEPLOY_APP_DIR: app,
        ...extraEnv,
      },
    });
  }

  it('refuses to deploy when the env file is missing', () => {
    const missing = join(work, 'missing.env');
    const result = deploy({ DEPLOY_ENV_FILE: missing, DEPLOY_SKIP_RESTART: '1' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /missing env file/);
  });

  it('refuses to deploy when DISCORD_TOKEN is empty', () => {
    const emptyToken = join(work, 'empty-token.env');
    writeFileSync(emptyToken, 'DISCORD_TOKEN=\nWATCH_USER_IDS=111111111111111111,222222222222222222\n');
    const result = deploy({ DEPLOY_ENV_FILE: emptyToken, DEPLOY_SKIP_RESTART: '1' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /DISCORD_TOKEN/);
    assert.doesNotMatch(result.stdout + result.stderr, /test-token-value/);
  });

  it('refuses to deploy when WATCH_USER_IDS is empty', () => {
    const emptyWatch = join(work, 'empty-watch.env');
    writeFileSync(emptyWatch, 'DISCORD_TOKEN=test-token-value\nWATCH_USER_IDS=\n');
    const result = deploy({ DEPLOY_ENV_FILE: emptyWatch, DEPLOY_SKIP_RESTART: '1' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /WATCH_USER_IDS/);
  });

  it('refuses Node.js older than 22.12', () => {
    const oldNodeDir = join(work, 'old-node');
    mkdirSync(oldNodeDir);
    writeExecutable(
      join(oldNodeDir, 'node'),
      `#!/bin/sh
if [ "$1" = "-p" ]; then
  echo "16.20.0"
  exit 0
fi
exec "${process.execPath}" "$@"
`,
    );
    const result = deploy({ DEPLOY_SKIP_RESTART: '1' }, `${oldNodeDir}:${stubBin}`);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Node\.js >=22\.12\.0/);
  });

  it('activates the tested commit, keeps .env, and restarts the service', () => {
    writeFileSync(join(app, 'README.md'), 'updated on main\n');
    git(app, ['add', 'README.md']);
    git(app, ['commit', '-m', 'update main']);
    const tested = git(app, ['rev-parse', 'HEAD']);
    git(app, ['push', 'origin', 'main']);
    git(app, ['reset', '--hard', 'HEAD~1']);
    assert.equal(readFileSync(join(app, 'README.md'), 'utf8'), 'fixture\n');

    const result = deploy({}, stubBin, [tested]);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.equal(readFileSync(join(app, 'README.md'), 'utf8'), 'fixture\n');
    assert.equal(readFileSync(join(app, 'current', 'README.md'), 'utf8'), 'updated on main\n');
    assert.equal(existsSync(envFile), true);
    assert.match(readFileSync(envFile, 'utf8'), /DISCORD_TOKEN=test-token-value/);
    assert.doesNotMatch(result.stdout + result.stderr, /test-token-value/);
    const systemctlLog = readFileSync(join(work, 'systemctl.log'), 'utf8');
    assert.match(systemctlLog, /restart discord-simple-sayer/);
    assert.match(systemctlLog, /is-active/);
  });

  it('skips a tested commit after main advances', () => {
    const result = deploy({}, stubBin, [git(app, ['rev-parse', 'HEAD'])]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Skipping tested commit/);
    assert.equal(readFileSync(join(app, 'current', 'README.md'), 'utf8'), 'updated on main\n');
  });

  it('keeps the active release when tests fail', () => {
    git(app, ['reset', '--hard', 'origin/main']);
    writeFileSync(join(app, 'README.md'), 'broken release\n');
    writeFileSync(join(app, 'package.json'), JSON.stringify({
      name: 'deploy-fixture',
      scripts: { test: 'node -e "process.exit(1)"' },
    }));
    git(app, ['add', 'README.md', 'package.json']);
    git(app, ['commit', '-m', 'broken release']);
    git(app, ['push', 'origin', 'main']);

    const result = deploy();
    assert.notEqual(result.status, 0);
    assert.equal(readFileSync(join(app, 'current', 'README.md'), 'utf8'), 'updated on main\n');
    git(app, ['revert', '--no-edit', 'HEAD']);
    git(app, ['push', 'origin', 'main']);
  });

  it('does not restart when DEPLOY_SKIP_RESTART=1', () => {
    rmSync(join(work, 'systemctl.log'), { force: true });
    const result = deploy({ DEPLOY_SKIP_RESTART: '1' });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /Skipping service restart/);
    assert.equal(existsSync(join(work, 'systemctl.log')), false);
  });
});
