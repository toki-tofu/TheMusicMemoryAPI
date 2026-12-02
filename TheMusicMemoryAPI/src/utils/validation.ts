import { isIP } from "node:net";

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; message: string };

const COMMON_PASSWORDS = new Set([
  "123456789012",
  "1234567890123",
  "admin123456!",
  "azerty12345!",
  "azerty123456!",
  "changeme123!",
  "letmein12345!",
  "motdepasse123!",
  "p@ssw0rd1234",
  "passw0rd123!",
  "password123!",
  "password1234!",
  "qwerty12345!",
  "qwerty123456!",
  "themusicmemory1!",
  "welcome12345!",
]);

function hasControlCharacters(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/**
 * Verifies that a decoded JSON body is a non-null plain object (not null or an array).
 */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Validates that a login is a trimmed string of 3 to 100 characters with no control characters.
 */
export function validateLogin(login: unknown): ValidationResult<string> {
  if (typeof login !== "string") {
    return { ok: false, message: "Login is required" };
  }

  if (hasControlCharacters(login)) {
    return { ok: false, message: "Login must not contain control characters" };
  }

  const normalized = login.trim();
  if (normalized.length < 3 || normalized.length > 100) {
    return { ok: false, message: "Login must contain between 3 and 100 characters" };
  }

  return { ok: true, value: normalized };
}

/**
 * Enforces password complexity, UTF-8 byte length (<= 72 for bcrypt), common password rejection,
 * control character rejection, and ensures the password does not contain the user's login.
 */
export function validatePasswordStrength(
  password: unknown,
  login?: string,
): ValidationResult<string> {
  if (typeof password !== "string") {
    return { ok: false, message: "Password is required" };
  }

  if (hasControlCharacters(password)) {
    return { ok: false, message: "Password must not contain control characters" };
  }

  if (password.length < 12) {
    return { ok: false, message: "Password must contain at least 12 characters" };
  }

  const byteLength = new TextEncoder().encode(password).byteLength;
  if (byteLength > 72) {
    return { ok: false, message: "Password must not exceed 72 UTF-8 bytes" };
  }

  const hasLowercase = /[a-z]/.test(password);
  const hasUppercase = /[A-Z]/.test(password);
  const hasDigit = /[0-9]/.test(password);
  const hasSpecial = /[^A-Za-z0-9\s]/.test(password);

  if (!hasLowercase || !hasUppercase || !hasDigit || !hasSpecial) {
    return {
      ok: false,
      message:
        "Password must include at least one lowercase letter, one uppercase letter, one digit, and one special character",
    };
  }

  const normalizedPassword = password.toLowerCase();
  if (COMMON_PASSWORDS.has(normalizedPassword)) {
    return { ok: false, message: "Password is too common" };
  }

  if (typeof login === "string") {
    const normalizedLogin = login.trim().toLowerCase();
    if (normalizedLogin.length >= 3 && normalizedPassword.includes(normalizedLogin)) {
      return { ok: false, message: "Password must not contain your login" };
    }
  }

  return { ok: true, value: password };
}

/**
 * Validates that an albumId is a non-empty string up to 255 characters without control characters.
 */
export function validateAlbumId(albumId: unknown): ValidationResult<string> {
  if (typeof albumId !== "string" || hasControlCharacters(albumId)) {
    return { ok: false, message: "A valid albumId is required" };
  }

  const normalized = albumId.trim();
  if (normalized.length === 0 || albumId.length > 255) {
    return { ok: false, message: "A valid albumId is required" };
  }

  return { ok: true, value: normalized };
}

/**
 * Validates that a rating is an integer between 1 and 5 inclusive.
 */
export function validateRating(rating: unknown): ValidationResult<number> {
  if (
    typeof rating !== "number" ||
    !Number.isInteger(rating) ||
    rating < 1 ||
    rating > 5
  ) {
    return { ok: false, message: "Rating must be an integer between 1 and 5" };
  }

  return { ok: true, value: rating };
}

/**
 * Validates and normalizes a client IPv4 or IPv6 address for rate limiting.
 */
export function normalizeClientIp(ip: unknown): string | null {
  if (typeof ip !== "string") {
    return null;
  }

  let candidate = ip.trim();
  if (candidate.length === 0 || candidate.length > 64) {
    return null;
  }

  // Strip optional brackets and port from IPv6 literals such as [::1]:8787.
  if (candidate.startsWith("[")) {
    const closingBracketIndex = candidate.indexOf("]");
    if (closingBracketIndex <= 1) {
      return null;
    }
    candidate = candidate.slice(1, closingBracketIndex);
  } else {
    // Strip optional :port from IPv4 literals such as 127.0.0.1:8787.
    const firstColon = candidate.indexOf(":");
    const lastColon = candidate.lastIndexOf(":");
    if (firstColon !== -1 && firstColon === lastColon) {
      const possibleIp = candidate.slice(0, firstColon);
      if (isIP(possibleIp) === 4) {
        candidate = possibleIp;
      }
    }
  }

  if (candidate.toLowerCase().startsWith("::ffff:")) {
    const mappedIpv4 = candidate.slice(7);
    if (isIP(mappedIpv4) === 4) {
      return mappedIpv4;
    }
  }

  const version = isIP(candidate);
  if (version === 4) {
    return candidate;
  }
  if (version === 6) {
    return candidate.toLowerCase();
  }

  return null;
}
