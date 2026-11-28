import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Model backends for `stuckmap docs`. stuckmap never holds an API key: it hands
 * the (redacted) prompt to an agent CLI the user already has and pays for.
 * The CLI runs in an empty temporary directory so it can't read the repo.
 */
export type LlmBackend = 'claude-cli' | 'codex-cli' | 'none';
export const LLM_BACKENDS: LlmBackend[] = ['claude-cli', 'codex-cli', 'none'];

export interface LlmOptions {
  model?: string;
  timeoutMs?: number;
}

export interface RunResult {
  stdout: string;
  stderr: string;
  code: number | null;
}

export function runCommand(bin: string, args: string[], input: string, opts: { cwd: string; timeoutMs: number }): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd: opts.cwd, stdio: ['pipe', 'pipe', 'pipe'], env: process.env });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`${bin} did not finish within ${Math.round(opts.timeoutMs / 1000)}s`));
    }, opts.timeoutMs);
    child.stdout.on('data', (d: Buffer) => (stdout += d.toString('utf8')));
    child.stderr.on('data', (d: Buffer) => (stderr += d.toString('utf8')));
    child.on('error', (err: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      reject(
        err.code === 'ENOENT'
          ? new Error(`"${bin}" was not found on PATH. Install it, or use --llm none to answer the prompt yourself.`)
          : err,
      );
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ stdout, stderr, code });
    });
    child.stdin.on('error', () => {}); // the child may exit before reading everything
    child.stdin.end(input);
  });
}

function fail(name: string, r: RunResult): never {
  const detail = (r.stderr || r.stdout).trim().split('\n').slice(-5).join('\n');
  throw new Error(`${name} exited with code ${r.code}${detail ? `:\n${detail}` : ''}`);
}

export async function complete(backend: Exclude<LlmBackend, 'none'>, prompt: string, opts: LlmOptions = {}): Promise<string> {
  const cwd = mkdtempSync(path.join(os.tmpdir(), 'stuckmap-llm-'));
  const timeoutMs = opts.timeoutMs ?? 10 * 60_000;
  try {
    if (backend === 'claude-cli') {
      const bin = process.env.STUCKMAP_CLAUDE_BIN || 'claude';
      const args = ['-p', '--output-format', 'text', ...(opts.model ? ['--model', opts.model] : [])];
      const r = await runCommand(bin, args, prompt, { cwd, timeoutMs });
      if (r.code !== 0) fail('claude', r);
      return r.stdout;
    }
    const bin = process.env.STUCKMAP_CODEX_BIN || 'codex';
    const outFile = path.join(cwd, 'last-message.txt');
    const args = [
      'exec',
      '--skip-git-repo-check',
      '--sandbox',
      'read-only',
      '--output-last-message',
      outFile,
      ...(opts.model ? ['--model', opts.model] : []),
      '-',
    ];
    const r = await runCommand(bin, args, prompt, { cwd, timeoutMs });
    if (r.code !== 0) fail('codex', r);
    try {
      return readFileSync(outFile, 'utf8');
    } catch {
      return r.stdout;
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}
