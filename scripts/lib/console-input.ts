import { createInterface, type Interface } from 'node:readline/promises';

const CTRL_C = '\u0003';
const LINE_BREAKS = new Set(['\r', '\n']);
const BACKSPACES = new Set(['\u007f', '\b']);

let pipedInput: { reader: Interface; lines: AsyncIterator<string> } | undefined;

export async function ask(question: string): Promise<string> {
  if (!process.stdin.isTTY) return (await readPipedLine()).trim();
  const reader = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await reader.question(question)).trim();
  } finally {
    reader.close();
  }
}

export function askHidden(question: string): Promise<string> {
  return process.stdin.isTTY ? readHiddenFromTerminal(question) : readPipedLine();
}

export function closeInput(): void {
  pipedInput?.reader.close();
  pipedInput = undefined;
}

async function readPipedLine(): Promise<string> {
  if (!pipedInput) {
    const reader = createInterface({ input: process.stdin });
    pipedInput = { reader, lines: reader[Symbol.asyncIterator]() };
  }
  const { value, done } = await pipedInput.lines.next();
  if (done) throw new Error('Вхідні дані закінчились раніше, ніж очікувалось.');
  return value;
}

function readHiddenFromTerminal(question: string): Promise<string> {
  const { stdin, stdout } = process;
  stdout.write(question);
  stdin.setRawMode(true);
  stdin.setEncoding('utf8');
  stdin.resume();

  return new Promise((resolve, reject) => {
    let value = '';

    const stopReading = (leftover: string) => {
      stdin.off('data', onData);
      if (leftover) stdin.unshift(leftover);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write('\n');
    };

    const onData = (chunk: string) => {
      const chars = [...chunk];
      for (const [index, char] of chars.entries()) {
        if (LINE_BREAKS.has(char)) {
          stopReading(textAfterLineBreak(chars, index));
          resolve(value);
          return;
        }
        if (char === CTRL_C) {
          stopReading('');
          reject(new Error('Скасовано.'));
          return;
        }
        value = applyKeystroke(value, char);
      }
    };

    stdin.on('data', onData);
  });
}

function applyKeystroke(value: string, char: string): string {
  if (BACKSPACES.has(char)) return [...value].slice(0, -1).join('');
  if (char >= ' ') return value + char;
  return value;
}

function textAfterLineBreak(chars: string[], breakIndex: number): string {
  const isCrLf = chars[breakIndex] === '\r' && chars[breakIndex + 1] === '\n';
  return chars.slice(breakIndex + (isCrLf ? 2 : 1)).join('');
}
