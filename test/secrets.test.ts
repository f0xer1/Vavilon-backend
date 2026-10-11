import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const SECRET_PATTERNS: { name: string; pattern: RegExp }[] = [
  { name: 'Groq API key', pattern: /gsk_[A-Za-z0-9]{20,}/ },
  { name: 'Google API key', pattern: /AIza[0-9A-Za-z_-]{35}/ },
  { name: 'OpenAI-style secret key', pattern: /sk-[A-Za-z0-9_-]{32,}/ },
  {
    name: 'Neon connection string',
    pattern: /postgres(?:ql)?:\/\/[^\s'"<>]+@[a-z0-9-]+[a-z0-9.-]*\.neon\.tech/,
  },
];

function trackedFiles(): string[] {
  return execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
}

describe('repository', () => {
  it('contains no secrets in tracked files', () => {
    const findings = trackedFiles().flatMap((file) => {
      const text = readFileSync(file, 'utf8');
      return SECRET_PATTERNS.filter(({ pattern }) => pattern.test(text)).map(
        ({ name }) => `${file}: ${name}`,
      );
    });
    expect(findings).toEqual([]);
  });

  it('keeps env files out of git', () => {
    const envFiles = trackedFiles().filter((file) => /(^|\/)\.env(\.|$)/.test(file));
    expect(envFiles.filter((file) => !file.endsWith('.env.example'))).toEqual([]);
  });
});
