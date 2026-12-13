const terminalToAgent = new Map<string, string>();
const listeners = new Set<() => void>();

let tuiEnabled = true;
const enabledListeners = new Set<(enabled: boolean) => void>();

export function isTuiHandoffEnabled(): boolean {
  return tuiEnabled;
}

export function setTuiHandoffEnabled(next: boolean): void {
  if (tuiEnabled === next) return;
  tuiEnabled = next;
  for (const listener of enabledListeners) {
    listener(next);
  }
}

export function subscribeTuiHandoffEnabled(listener: (enabled: boolean) => void): () => void {
  enabledListeners.add(listener);
  return () => {
    enabledListeners.delete(listener);
  };
}

export function setTerminalHandoff(terminalId: string, agentId: string): void {
  // Startup replays every workspace's mappings; skip no-op writes so each one doesn't
  // refresh every workspace header button (O(workspaces x mappings) button updates).
  if (terminalToAgent.get(terminalId) === agentId) return;
  terminalToAgent.set(terminalId, agentId);
  for (const listener of listeners) listener();
}

export function clearTerminalHandoff(terminalId: string): void {
  if (terminalToAgent.delete(terminalId)) {
    for (const listener of listeners) listener();
  }
}

export function getAgentForTerminal(terminalId: string): string | undefined {
  return terminalToAgent.get(terminalId);
}

export function subscribeTerminalHandoffs(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resetAllTerminalHandoffs(): void {
  terminalToAgent.clear();
  listeners.clear();
}
