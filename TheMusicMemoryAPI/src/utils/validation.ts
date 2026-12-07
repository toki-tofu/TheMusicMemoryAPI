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
 * Vérifie qu'un corps JSON décodé est un objet simple non nul (ni null, ni tableau).
 */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Valide que l'identifiant est une chaîne nettoyée de 3 à 100 caractères sans caractère de contrôle.
 */
export function validateLogin(login: unknown): ValidationResult<string> {
  if (typeof login !== "string") {
    return { ok: false, message: "L'identifiant est requis" };
  }

  if (hasControlCharacters(login)) {
    return { ok: false, message: "L'identifiant ne doit pas contenir de caractères de contrôle" };
  }

  const normalized = login.trim();
  if (normalized.length < 3 || normalized.length > 100) {
    return { ok: false, message: "L'identifiant doit contenir entre 3 et 100 caractères" };
  }

  return { ok: true, value: normalized };
}

/**
 * Vérifie la complexité du mot de passe (au moins 12 caractères, minuscule, majuscule, chiffre et caractère spécial),
 * la longueur en octets UTF-8 (<= 72 pour bcrypt), le rejet des mots de passe courants,
 * le rejet des caractères de contrôle, et s'assure que le mot de passe ne contient pas l'identifiant.
 */
export function validatePasswordStrength(
  password: unknown,
  login?: string,
): ValidationResult<string> {
  if (typeof password !== "string") {
    return { ok: false, message: "Le mot de passe est requis" };
  }

  if (hasControlCharacters(password)) {
    return { ok: false, message: "Le mot de passe ne doit pas contenir de caractères de contrôle" };
  }

  if (password.length < 12) {
    return { ok: false, message: "Le mot de passe doit contenir au moins 12 caractères" };
  }

  const byteLength = new TextEncoder().encode(password).byteLength;
  if (byteLength > 72) {
    return { ok: false, message: "Le mot de passe ne doit pas dépasser 72 octets en UTF-8" };
  }

  const hasLowercase = /[a-z]/.test(password);
  const hasUppercase = /[A-Z]/.test(password);
  const hasDigit = /[0-9]/.test(password);
  const hasSpecial = /[^A-Za-z0-9\s]/.test(password);

  if (!hasLowercase || !hasUppercase || !hasDigit || !hasSpecial) {
    return {
      ok: false,
      message:
        "Le mot de passe doit contenir au moins une lettre minuscule, une lettre majuscule, un chiffre et un caractère spécial",
    };
  }

  const normalizedPassword = password.toLowerCase();
  if (COMMON_PASSWORDS.has(normalizedPassword)) {
    return { ok: false, message: "Ce mot de passe est trop courant" };
  }

  if (typeof login === "string") {
    const normalizedLogin = login.trim().toLowerCase();
    if (normalizedLogin.length >= 3 && normalizedPassword.includes(normalizedLogin)) {
      return { ok: false, message: "Le mot de passe ne doit pas contenir votre identifiant" };
    }
  }

  return { ok: true, value: password };
}

/**
 * Valide que l'identifiant d'album est une chaîne non vide de 255 caractères maximum sans caractère de contrôle.
 */
export function validateAlbumId(albumId: unknown): ValidationResult<string> {
  if (typeof albumId !== "string" || hasControlCharacters(albumId)) {
    return { ok: false, message: "Un identifiant d'album valide est requis" };
  }

  const normalized = albumId.trim();
  if (normalized.length === 0 || albumId.length > 255) {
    return { ok: false, message: "Un identifiant d'album valide est requis" };
  }

  return { ok: true, value: normalized };
}

/**
 * Valide que la note est un nombre entier compris entre 1 et 5 inclus.
 */
export function validateRating(rating: unknown): ValidationResult<number> {
  if (
    typeof rating !== "number" ||
    !Number.isInteger(rating) ||
    rating < 1 ||
    rating > 5
  ) {
    return { ok: false, message: "La note doit être un nombre entier compris entre 1 et 5" };
  }

  return { ok: true, value: rating };
}

/**
 * Valide et normalise une adresse IPv4 ou IPv6 cliente pour la limitation de débit.
 */
export function normalizeClientIp(ip: unknown): string | null {
  if (typeof ip !== "string") {
    return null;
  }

  let candidate = ip.trim();
  if (candidate.length === 0 || candidate.length > 64) {
    return null;
  }

  // Retire les crochets et le port éventuels d'une adresse IPv6 comme [::1]:8787.
  if (candidate.startsWith("[")) {
    const closingBracketIndex = candidate.indexOf("]");
    if (closingBracketIndex <= 1) {
      return null;
    }
    candidate = candidate.slice(1, closingBracketIndex);
  } else {
    // Retire le :port éventuel d'une adresse IPv4 comme 127.0.0.1:8787.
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
