const STORAGE_KEY = "playerKey";
const HOST_STORAGE_KEY = "hostSession";
const KEY = /^[0-9a-f]{64}$/;

const toHex = (bytes) =>
  [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");

const sha256Hex = async (text) =>
  toHex(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
    ),
  );

const randomKey = () => toHex(crypto.getRandomValues(new Uint8Array(32)));

/**
 * The public player id that belongs to a private player key, derived the same way as by the live session server:
 * the first 128 bits of the key's SHA-256 digest, in hex.
 * @param key the private player key, 64 hex digits
 * @returns {Promise<string>}
 */
export const playerIdFor = async (key) => (await sha256Hex(key)).slice(0, 32);

/**
 * The session id that belongs to a private host key, derived the same way as by the live session server: the first
 * 80 bits of the SHA-256 digest of "session:" and the key, in hex.
 * @param key the session's private host key, 64 hex digits
 * @returns {Promise<string>}
 */
export const sessionIdFor = async (key) =>
  (await sha256Hex("session:" + key)).slice(0, 20);

/**
 * This browser's player identity, created on first use and kept in localStorage. Only the live session server ever
 * sees the key; other players know this player by the id derived from it, which can't be used to connect as them.
 * @returns {Promise<{key: string, id: string}>}
 */
export const getIdentity = async () => {
  let key = localStorage.getItem(STORAGE_KEY);
  if (!KEY.test(key || "")) {
    key = randomKey();
    localStorage.setItem(STORAGE_KEY, key);
  }
  return { key, id: await playerIdFor(key) };
};

/**
 * Start a new session to host: create a private host key, and keep it in localStorage with the session id derived
 * from it, replacing any earlier one. Only the holder of the key can host the session, so links can be shared freely.
 * @returns {Promise<string>} the new session id
 */
export const createHostSession = async () => {
  const key = randomKey();
  const id = await sessionIdFor(key);
  localStorage.setItem(HOST_STORAGE_KEY, JSON.stringify({ id, key }));
  return id;
};

/**
 * The private host key for a session this browser started, if it has one.
 * @param sessionId
 * @returns {?string} the key, or null for sessions started elsewhere or by older versions of the app
 */
export const hostKeyFor = (sessionId) => {
  try {
    const { id, key } = JSON.parse(localStorage.getItem(HOST_STORAGE_KEY));
    return id === sessionId && KEY.test(key) ? key : null;
  } catch {
    return null;
  }
};
