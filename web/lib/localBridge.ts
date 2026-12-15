// Where /live finds Raid Mimic's agent on the player's own PC (127.0.0.1).
// Mimic starts its agent at 7779 and, when that is taken, keeps the first free port in 7777-7799 (apps/mimic/main.js
// BASE_PORT and the first-launch probe); a standalone parser uses 7777. So the page looks across that range, in Mimic's
// order. Another program on one of these ports is skipped: only a reply shaped like the bridge's counts.

export const BRIDGE_PORTS: number[] = [7779, ...Array.from({ length: 20 }, (_, i) => 7780 + i), 7777, 7778];

export const bridgeUrl = (port: number) => `http://127.0.0.1:${port}/api/web-bridge`;

// 200 {v:1, ...} when allowed; 403 {error:'not_allowed', allow_url} before the player presses Allow.
export function isBridgeReply(status: number, j: unknown): boolean {
  if (!j || typeof j !== 'object') return false;
  if (status === 200) return (j as { v?: unknown }).v === 1;
  if (status === 403) return (j as { error?: unknown }).error === 'not_allowed';
  return false;
}

// The saved port first (where the agent was last time), then the rest in Mimic's order.
export function portOrder(saved: number | null): number[] {
  return saved && BRIDGE_PORTS.includes(saved) ? [saved, ...BRIDGE_PORTS.filter(p => p !== saved)] : BRIDGE_PORTS;
}
