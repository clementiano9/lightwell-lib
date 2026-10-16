// The browser tests run under node (`node --test tests/ui/<name>.test.mjs`). `bun test` also finds *.test.mjs files and
// would try to run them without a browser, so under bun these helpers register nothing.
const underBun = typeof Bun !== "undefined";
const real = underBun ? null : await import("node:test");
const noop = () => {};

export const describe = real ? real.describe : noop;
export const test = real ? real.test : noop;
export const before = real ? real.before : noop;
export const after = real ? real.after : noop;
