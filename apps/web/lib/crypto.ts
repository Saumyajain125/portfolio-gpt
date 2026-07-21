/**
 * Masks the CAS password before it leaves the browser: fetch the API's RSA public
 * key and encrypt with RSA-OAEP(SHA-256) via WebCrypto, so the plaintext never
 * appears in the HTTP body. Returns `{}` if crypto is unavailable (non-secure
 * context) — the caller then falls back to plaintext, which TLS still protects.
 */
let cachedKey: Promise<CryptoKey | null> | null = null;

function importPublicKey(): Promise<CryptoKey | null> {
  return (async () => {
    try {
      const res = await fetch('/api/crypto/public-key');
      if (!res.ok) return null;
      const { publicKey } = (await res.json()) as { publicKey: string };
      const der = Uint8Array.from(atob(publicKey), (c) => c.charCodeAt(0));
      return await crypto.subtle.importKey(
        'spki',
        der,
        { name: 'RSA-OAEP', hash: 'SHA-256' },
        false,
        ['encrypt'],
      );
    } catch {
      return null;
    }
  })();
}

export async function encryptPassword(
  password: string,
): Promise<{ passwordEnc: string } | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  cachedKey ??= importPublicKey();
  const key = await cachedKey;
  if (!key) return null;

  const ciphertext = await crypto.subtle.encrypt(
    { name: 'RSA-OAEP' },
    key,
    new TextEncoder().encode(password),
  );
  const bytes = new Uint8Array(ciphertext);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return { passwordEnc: btoa(binary) };
}
