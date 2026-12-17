/**
 * Cryptographic and Security Utilities for Web Code Game
 * Leverages Web Crypto API for zero-dependency client-side and edge cryptographic operations.
 */

// Generate random cryptographic salt using Web Crypto API (Fail-closed)
export function generateSalt(length = 16): string {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const array = new Uint8Array(length);
    crypto.getRandomValues(array);
    return Array.from(array, (byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  throw new Error('Web Crypto API (crypto.getRandomValues) is required to generate secure cryptographic salt. Failing closed.');
}
// Password hashing is performed strictly server-side in Edge Workers using server-only PASSWORD_PEPPER (Rule 10.5).

// Generate Secure Session Token
export function generateSessionToken(userId: string): string {
  const randomPart = generateSalt(24);
  const timestamp = Date.now().toString(36);
  return `pine_tok_${userId}_${timestamp}_${randomPart}`;
}

// Generate high quality SVG avatar based on username seed
export function generateAvatarUrl(username: string): string {
  const encoded = encodeURIComponent(username.trim().toLowerCase());
  return `https://api.dicebear.com/7.x/bottts/svg?seed=${encoded}&backgroundColor=0b0d19,16192e,241a45`;
}

// Password Strength Evaluator
export interface PasswordStrengthResult {
  score: number; // 0 to 4
  label: 'Very weak' | 'Weak' | 'Medium' | 'Strong' | 'Maximum security';
  color: string; // Tailwind color class or hex
  barWidth: string; // percentage string
  feedback: string[];
}

export function calculatePasswordStrength(password: string): PasswordStrengthResult {
  if (!password) {
    return {
      score: 0,
      label: 'Very weak',
      color: 'bg-muted-foreground/30',
      barWidth: '0%',
      feedback: ['Please enter a password of at least 6 characters'],
    };
  }

  let score = 0;
  const feedback: string[] = [];

  if (password.length >= 6) score += 1;
  else feedback.push('Minimum length is 6 characters');

  if (password.length >= 10) score += 1;

  if (/[A-Z]/.test(password)) score += 0.75;
  else feedback.push('Include at least 1 uppercase letter (A-Z)');

  if (/[a-z]/.test(password)) score += 0.5;

  if (/[0-9]/.test(password)) score += 0.75;
  else feedback.push('Include at least 1 number (0-9)');

  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  else feedback.push('Add a special character (@, #, $, %, !)');

  const roundedScore = Math.min(4, Math.max(1, Math.floor(score)));

  switch (roundedScore) {
    case 1:
      return {
        score: 1,
        label: 'Weak',
        color: 'bg-rose-500 text-rose-400',
        barWidth: '25%',
        feedback,
      };
    case 2:
      return {
        score: 2,
        label: 'Medium',
        color: 'bg-amber-500 text-amber-400',
        barWidth: '50%',
        feedback,
      };
    case 3:
      return {
        score: 3,
        label: 'Strong',
        color: 'bg-indigo-500 text-indigo-400',
        barWidth: '75%',
        feedback: feedback.length > 0 ? feedback : ['Strong password'],
      };
    case 4:
    default:
      return {
        score: 4,
        label: 'Maximum security',
        color: 'bg-emerald-500 text-emerald-400',
        barWidth: '100%',
        feedback: ['Password meets maximum Cloudflare Edge security strength'],
      };
  }
}

// Input Validators
export function isValidUsername(username: string): { valid: boolean; message?: string } {
  const clean = username.trim();
  if (clean.length < 3) return { valid: false, message: 'Username must be at least 3 characters.' };
  if (clean.length > 25) return { valid: false, message: 'Username must not exceed 25 characters.' };
  if (!/^[a-zA-Z0-9_-]+$/.test(clean)) {
    return { valid: false, message: 'Username may only contain letters, numbers, hyphens (-), and underscores (_).' };
  }
  return { valid: true };
}

export function isValidEmail(email: string): boolean {
  if (!email || !email.trim()) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function maskEmail(email: string): string {
  if (!email || !email.includes('@')) return email;
  const [user, domain] = email.split('@');
  if (user.length <= 2) return `${user}***@${domain}`;
  return `${user.substring(0, 2)}***${user.slice(-1)}@${domain}`;
}
