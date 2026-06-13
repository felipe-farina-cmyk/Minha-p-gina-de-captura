// Helpers de hashing e normalização exigidos pelo Advanced Matching do Meta.
// PII tem que ser SHA-256 hex, lowercase + trim antes de hashear.
import { createHash } from "node:crypto";

export function sha256(input) {
  if (input === null || input === undefined) return null;
  const normalized = String(input).trim().toLowerCase();
  if (!normalized) return null;
  return createHash("sha256").update(normalized).digest("hex");
}

// Telefone BR -> E.164 só dígitos com DDI 55.
export function normalizePhoneE164(raw) {
  const digits = String(raw ?? "").replace(/\D+/g, "");
  if (digits.length === 0) return digits;
  if (digits.startsWith("55") && digits.length >= 12 && digits.length <= 13) {
    return digits;
  }
  return `55${digits}`;
}

// Monta o bloco user_data (Advanced Matching) compartilhado entre os eventos.
// Campos hasheados vão como array (exigência do Meta). fbp/fbc/ip/ua vão crus.
export function buildUserData({ phone, email, name, externalId, fbp, fbc, ip, userAgent }) {
  const userData = {};
  if (fbp) userData.fbp = fbp;
  if (fbc) userData.fbc = fbc;
  if (ip) userData.client_ip_address = ip;
  if (userAgent) userData.client_user_agent = userAgent;

  const ph = sha256(normalizePhoneE164(phone));
  if (ph) userData.ph = [ph];

  const em = sha256(email);
  if (em) userData.em = [em];

  const ext = sha256(externalId);
  if (ext) userData.external_id = [ext];

  const parts = String(name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length > 0) {
    const fn = sha256(parts[0]);
    if (fn) userData.fn = [fn];
    if (parts.length > 1) {
      const ln = sha256(parts.slice(1).join(" "));
      if (ln) userData.ln = [ln];
    }
  }
  return userData;
}
