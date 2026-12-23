const STORAGE_KEY = "playerKey";
const PLAYER_KEY = /^[0-9a-f]{64}$/;

const toHex = (bytes) =>
  [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");

/**
 * The public player id that belongs to a private player key, derived the same way as by the live session server:
 * the first 128 bits of the key's SHA-256 digest, in hex.
 * @param key the private player key, 64 hex digits
 * @returns {Promise<string>}
 */
export const playerIdFor = async (key) => {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(key),
  );
  return toHex(new Uint8Array(digest)).slice(0, 32);
};

/**
 * This browser's player identity, created on first use and kept in localStorage. Only the live session server ever
 * sees the key; other players know this player by the id derived from it, which can't be used to connect as them.
 * @returns {Promise<{key: string, id: string}>}
 */
export const getIdentity = async () => {
  let key = localStorage.getItem(STORAGE_KEY);
  if (!PLAYER_KEY.test(key || "")) {
    key = toHex(crypto.getRandomValues(new Uint8Array(32)));
    localStorage.setItem(STORAGE_KEY, key);
  }
  return { key, id: await playerIdFor(key) };
};
