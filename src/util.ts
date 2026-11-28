// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g;

export function stripAnsi(s: string | undefined): string {
  return (s ?? '').replace(ANSI, '');
}

export function truncate(s: string | undefined, max: number): string {
  if (!s) return '';
  return s.length <= max ? s : s.slice(0, max) + `\n…[${s.length - max} chars cut]`;
}

/** Keep head and tail; failures often put the key line at the end of logs. */
export function headTail(s: string | undefined, max: number): string {
  if (!s) return '';
  if (s.length <= max) return s;
  const half = Math.floor(max / 2);
  return s.slice(0, half) + `\n…[${s.length - max} chars cut]…\n` + s.slice(-half);
}

export function firstLines(s: string, n: number): string {
  return s.split('\n').slice(0, n).join('\n');
}
