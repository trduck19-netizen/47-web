/**
 * Utility functions for game license verification & badges.
 * Rules:
 * - Only games with genuine Vietnamese G1 licenses (ABEI - G1, QD-BTTTT, QD-PTTH&TTDT, QD-BVHTTDL) are verified.
 * - All other games (international, global, G234, or unverified) are categorized as International.
 */
import { normalizeAsciiLower } from './asciiNormalize';

export interface GameLicenseLike {
  so_giay_phep?: string | null;
  license_number?: string | null;
  trang_thai_gp?: string | null;
}

/**
 * Checks if a game has an official Vietnamese G1 license.
 * Returns true ONLY for G1 licensed games; false for international and non-G1 games.
 */
export function isG1Licensed(game?: GameLicenseLike | null): boolean {
  if (!game) return false;

  const statusAscii = normalizeAsciiLower(game.trang_thai_gp || '');
  const licenseAscii = normalizeAsciiLower(game.so_giay_phep || game.license_number || '');

  // If explicitly flagged as international or global, it is NOT a VN G1 license
  if (/quoc te|toan cau|global|ch play/i.test(licenseAscii)) {
    return false;
  }

  // If status explicitly confirms G1 license and is not negated
  if (/\bg1\b/i.test(statusAscii) && !/khong|chua/i.test(statusAscii)) {
    return true;
  }

  // G234 (GXN) is NOT G1
  if (/g234/i.test(statusAscii) || /gxn/i.test(licenseAscii)) {
    return false;
  }

  // Check official G1 decision format: QD-BTTTT, QD-PTTH&TTDT, QD-BVHTTDL
  if (/qd-(btttt|ptth&ttdt|bvhttdl)/i.test(licenseAscii)) {
    return true;
  }

  return false;
}
