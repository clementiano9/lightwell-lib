// PRD 5.10 stage 10: the Anthropic API key, for provider: api only. Checked each call rather than cached, since the
// owner can add or remove the Keychain item at any time without restarting the daemon.
const KEYCHAIN_SERVICE = "lightwell-anthropic";

export async function anthropicApiKey(env: Record<string, string | undefined> = process.env): Promise<string | null> {
  const fromEnv = env.ANTHROPIC_API_KEY?.trim();
  if (fromEnv) return fromEnv;
  try {
    const proc = Bun.spawn(["security", "find-generic-password", "-w", "-s", KEYCHAIN_SERVICE], { stdout: "pipe", stderr: "ignore", stdin: "ignore" });
    const timer = setTimeout(() => proc.kill(), 2500);
    const [out, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
    clearTimeout(timer);
    const key = out.trim();
    return code === 0 && key ? key : null;
  } catch {
    return null;
  }
}

async function runSecurity(args: string[]): Promise<boolean> {
  try {
    const proc = Bun.spawn(["security", ...args], { stdout: "ignore", stderr: "ignore", stdin: "ignore" });
    const timer = setTimeout(() => proc.kill(), 2500);
    const code = await proc.exited;
    clearTimeout(timer);
    return code === 0;
  } catch {
    return false;
  }
}

// Written from Settings (owner action only); never read back, only replaced or removed.
export const setAnthropicApiKey = (key: string): Promise<boolean> => runSecurity(["add-generic-password", "-U", "-a", "lightwell", "-s", KEYCHAIN_SERVICE, "-w", key]);
export const clearAnthropicApiKey = (): Promise<boolean> => runSecurity(["delete-generic-password", "-s", KEYCHAIN_SERVICE]);
