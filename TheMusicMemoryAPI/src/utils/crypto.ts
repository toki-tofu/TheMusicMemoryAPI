const HKDF_SALT = new TextEncoder().encode("themusicmemory-api:v1");
const AES_INFO = new TextEncoder().encode("aes-256-gcm");
const HMAC_INFO = new TextEncoder().encode("hmac-sha256");
const IV_LENGTH_BYTES = 12;
const CIPHERTEXT_PREFIX = "v1";

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

function parseMasterKeyBytes(encryptionKey: string | undefined): Uint8Array<ArrayBuffer> {
  const trimmed = encryptionKey?.trim();
  if (!trimmed) {
    throw new Error("ENCRYPTION_KEY n'est pas configurée");
  }

  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return hexToBytes(trimmed);
  }

  try {
    const decoded = base64ToBytes(trimmed);
    if (decoded.byteLength === 32) {
      return decoded;
    }
  } catch {
    // Laisse passer vers l'erreur de validation ci-dessous.
  }

  throw new Error("ENCRYPTION_KEY doit être une clé de 32 octets encodée en base64 ou en hexadécimal");
}

async function importMasterKey(encryptionKey: string | undefined): Promise<CryptoKey> {
  const keyBytes = parseMasterKeyBytes(encryptionKey);
  return crypto.subtle.importKey("raw", keyBytes, "HKDF", false, ["deriveKey"]);
}

async function deriveAesKey(encryptionKey: string | undefined): Promise<CryptoKey> {
  const masterKey = await importMasterKey(encryptionKey);
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: HKDF_SALT,
      info: AES_INFO,
    },
    masterKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

async function deriveHmacKey(encryptionKey: string | undefined): Promise<CryptoKey> {
  const masterKey = await importMasterKey(encryptionKey);
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: HKDF_SALT,
      info: HMAC_INFO,
    },
    masterKey,
    { name: "HMAC", hash: "SHA-256", length: 256 },
    false,
    ["sign"],
  );
}

/**
 * Chiffre une chaîne UTF-8 sensible avec AES-256-GCM et un vecteur d'initialisation (IV) aléatoire de 12 octets.
 */
export async function encryptSensitiveValue(
  plaintext: string,
  encryptionKey: string | undefined,
): Promise<string> {
  const aesKey = await deriveAesKey(encryptionKey);
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH_BYTES));
  const encoded = new TextEncoder().encode(plaintext);

  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    aesKey,
    encoded,
  );

  return `${CIPHERTEXT_PREFIX}:${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(ciphertext))}`;
}

/**
 * Déchiffre une valeur précédemment produite par encryptSensitiveValue.
 */
export async function decryptSensitiveValue(
  encryptedValue: string,
  encryptionKey: string | undefined,
): Promise<string> {
  const parts = encryptedValue.split(":");
  if (parts.length !== 3 || parts[0] !== CIPHERTEXT_PREFIX) {
    throw new Error("Format de valeur chiffrée invalide");
  }

  const iv = base64ToBytes(parts[1]);
  if (iv.byteLength !== IV_LENGTH_BYTES) {
    throw new Error("Longueur du vecteur d'initialisation (IV) invalide");
  }

  const ciphertext = base64ToBytes(parts[2]);
  const aesKey = await deriveAesKey(encryptionKey);

  const plaintextBuffer = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv },
    aesKey,
    ciphertext,
  );

  return new TextDecoder().decode(plaintextBuffer);
}

/**
 * Calcule un condensat hexadécimal HMAC-SHA256 déterministe (index aveugle) pour rechercher des valeurs chiffrées.
 */
export async function createLookupHash(
  value: string,
  encryptionKey: string | undefined,
): Promise<string> {
  const hmacKey = await deriveHmacKey(encryptionKey);
  const signature = await crypto.subtle.sign(
    "HMAC",
    hmacKey,
    new TextEncoder().encode(value),
  );
  return bytesToHex(new Uint8Array(signature));
}
