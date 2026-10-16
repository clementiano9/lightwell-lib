export const EXIT = {
  ok: 0,
  error: 1,
  usage: 2,
  notFound: 3,
  daemonDown: 4,
  toolMissing: 5,
  invalid: 6,
  conflict: 7,
  partial: 10,
} as const;

export class CliError extends Error {
  constructor(
    public code: number,
    message: string,
  ) {
    super(message);
  }
}
