// Server-side twin of src/lib/features.ts. Lobbies stay switched off unless
// the deployment sets LOBBIES_ENABLED=true.
export function lobbiesEnabled(): boolean {
  return process.env.LOBBIES_ENABLED === 'true';
}
