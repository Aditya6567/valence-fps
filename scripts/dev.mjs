import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

// Compile server once, then start server + Vite dev client together.
const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';
const npxCmd = isWin ? 'npx.cmd' : 'npx';

function runStep(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: 'inherit', shell: isWin });
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${cmd} ${args.join(' ')} exited with code ${code}`));
    });
  });
}

async function main() {
  if (!existsSync('dist-server/server/index.js')) {
    await runStep(npmCmd, ['run', 'build:server']);
  } else {
    await runStep(npmCmd, ['run', 'build:server']);
  }

  const serverProc = spawn(process.execPath, ['dist-server/server/index.js'], {
    stdio: 'inherit',
    env: { ...process.env, PORT: process.env.API_PORT || '3001' },
  });

  const clientProc = spawn(npxCmd, ['vite', '--host'], {
    stdio: 'inherit',
    shell: isWin,
  });

  const shutdown = () => {
    serverProc.kill();
    clientProc.kill();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  serverProc.on('exit', (code) => {
    if (code && code !== 0) {
      console.error(`[dev] Server exited with code ${code}`);
    }
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
