// ICE (STUN / TURN) configuration.
// STUN free hai (Google). TURN optional hai: TURN_URL, TURN_USERNAME, TURN_PASSWORD env se aata hai.
// Credentials server se hi browser ko bheje jaate hain (kabhi frontend code mein hard-code nahi).

export const STUN_URLS = [
  'stun:stun.l.google.com:19302',
  'stun:stun1.l.google.com:19302',
];

export function buildIceServers(env = process.env) {
  const servers = [{ urls: STUN_URLS }];

  const turnUrls = (env.TURN_URL || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);

  if (turnUrls.length && env.TURN_USERNAME && env.TURN_PASSWORD) {
    servers.push({
      urls: turnUrls,
      username: env.TURN_USERNAME,
      credential: env.TURN_PASSWORD,
    });
  }

  return servers;
}
