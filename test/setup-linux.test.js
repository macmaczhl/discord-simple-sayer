import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

function run(script, args = []) {
  return spawnSync('bash', [join(ROOT, script), ...args], { encoding: 'utf8' });
}

describe('Linux bot user and service files', () => {
  it('pins the systemd unit to discord-sayer and the active release', () => {
    const unit = readFileSync(join(ROOT, 'deploy', 'discord-simple-sayer.service'), 'utf8');
    assert.match(unit, /^User=discord-sayer$/m);
    assert.match(unit, /^Group=discord-sayer$/m);
    assert.match(unit, /^Type=exec$/m);
    assert.match(unit, /^WorkingDirectory=\/home\/discord-sayer\/current$/m);
    assert.match(unit, /^Environment=DOTENV_CONFIG_PATH=\/home\/discord-sayer\/.env$/m);
    assert.match(unit, /^ExecStart=REPLACE_WITH_NODE_PATH app\.js$/m);
  });

  it('prints create-bot-user help for the discord-sayer home', () => {
    const result = run('scripts/create-bot-user.sh', ['--help']);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /discord-sayer/);
    assert.match(result.stdout, /\/home\/discord-sayer/);
  });

  it('refuses to create the bot user when not root', () => {
    if (process.getuid?.() === 0) {
      return;
    }
    const result = run('scripts/create-bot-user.sh');
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /run as root/);
  });

  it('prints install-service help and requires NODE_PATH', () => {
    const help = run('scripts/install-service.sh', ['--help']);
    assert.equal(help.status, 0, help.stderr);
    assert.match(help.stdout, /NODE_PATH/);
    assert.match(help.stdout, /discord-sayer/);
    assert.match(help.stdout, /\/home\/discord-sayer/);

    if (process.getuid?.() === 0) {
      return;
    }
    const result = run('scripts/install-service.sh');
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /run as root/);
  });

  it('defaults deploy.sh to the discord-sayer home checkout', () => {
    const help = run('scripts/deploy.sh', ['--help']);
    assert.equal(help.status, 0, help.stderr);
    assert.match(help.stdout, /\/home\/discord-sayer/);
    const script = readFileSync(join(ROOT, 'scripts', 'deploy.sh'), 'utf8');
    assert.match(script, /DEFAULT_APP_DIR=\/home\/discord-sayer/);
    assert.match(script, /BOT_USER=discord-sayer/);
  });
});
