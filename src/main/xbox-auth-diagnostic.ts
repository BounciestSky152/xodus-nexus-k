/** From upstream Nexus Launcher. Xbox error frames carry fixed stage names, HTTP status and one numeric code.
 * They never carry response text, identifiers, URLs or credentials. */
export const xboxAuthOperations = new Set(['profile', 'library', 'streaming', 'download', 'license', 'run', 'service', 'social']);
export const xboxAuthStages = new Set(['xbox-user', 'xbox-xsts'].flatMap(stage =>
  ['http', 'response', 'connect', 'timeout', 'request'].map(kind => `${stage}-${kind}`)));

export function xboxAuthDiagnostic(line: string): { stage: string; status?: number; serviceCode?: string } | undefined {
  const match = /^NEXUS_XBOX_AUTH_DIAGNOSTIC_V1 (xbox-(?:user|xsts)-(http|response|connect|timeout|request)) (0|[1-5][0-9]{2}) ([A-F0-9]{8})$/.exec(line);
  if (!match) return;
  const status = Number(match[3]);
  if (match[2] === 'http' ? status < 400 : match[2] === 'response' ? status < 100 || status >= 400 : status !== 0) return;
  if (match[2] !== 'http' && match[4] !== '00000000') return;
  return { stage: match[1], status: status || undefined, serviceCode: match[4] === '00000000' ? undefined : match[4] };
}

// Xbox's own refusal codes (XErr) that have a known reason and a fix the player can make.
const refusals: Record<string, string> = {
  '8015DC03': 'Xbox has banned this Microsoft account, so it can\u2019t use Xbox services.',
  '8015DC05': 'This account is restricted, and a parent or guardian hasn\u2019t allowed online play. They can change that at account.microsoft.com/family.',
  '8015DC09': 'This Microsoft account has no Xbox profile yet. Sign in once at xbox.com to create one, then sign in here again.',
  '8015DC0A': 'This account hasn\u2019t accepted the Xbox terms of use. Sign in at xbox.com to accept them, then try again.',
  '8015DC0B': 'Xbox isn\u2019t available in this account\u2019s country or region.',
  '8015DC0C': 'Xbox needs this account\u2019s age verified. Sign in at xbox.com to verify it, then try again.',
  '8015DC0D': 'Xbox blocked this account under its age verification or playtime rules. Sign in at xbox.com to check the account.',
  '8015DC0E': 'This is a child account. An adult needs to add it to a Microsoft family group before it can use Xbox services.',
};

/** A message the player can act on, for the last Xbox sign-in failure the backend reported. */
export function xboxAuthFailureMessage(failure: { stage: string; status?: number; serviceCode?: string }): string {
  const code = failure.serviceCode ? ` (code 0x${failure.serviceCode})` : '';
  const known = failure.serviceCode && refusals[failure.serviceCode];
  if (known) return known + code;
  const kind = failure.stage.split('-').at(-1);
  if (kind === 'timeout') return 'Xbox sign-in timed out. Check your connection and try again.';
  if (kind === 'connect' || kind === 'request') return 'Couldn\u2019t reach Xbox sign-in. Check your connection and try again.';
  if (kind === 'response') return 'Xbox sign-in sent a response Nexus K couldn\u2019t read. Try again; if it keeps happening, share the backend diagnostic log.';
  const status = failure.status ?? 0;
  if (status === 429) return 'Xbox sign-in is limiting requests right now. Wait a few minutes, then try again.';
  if (status >= 500) return `Xbox sign-in is having problems (HTTP ${status}). Try again later.`;
  return `Xbox refused the sign-in (HTTP ${status}${failure.serviceCode ? `, code 0x${failure.serviceCode}` : ''}). Sign in again in Settings; if it keeps happening, check the account at xbox.com.`;
}
