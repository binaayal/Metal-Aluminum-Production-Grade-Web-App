// Password rules for every way a password is set (new user, change, reset, owner bootstrap).
import bcrypt from 'bcrypt';

export const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_BYTES = 72; // bcrypt ignores anything after 72 bytes
const BCRYPT_ROUNDS = 12;

// Passwords that appear at the top of every breach list, plus local favourites. Checked
// in lower case, also with trailing digits and symbols removed ("Password2026!" → "password").
const COMMON = new Set(
  `password passw0rd p@ssword p@ssw0rd 123456789012 1234567890123 qwertyuiopas qwertyuiop123 1qaz2wsx3edc
  letmein welcome welcome123 admin administrator admin123 iloveyou monkey dragon football baseball master
  sunshine princess shadow superman trustno1 abc123 qwerty azerty starwars whatever freedom computer
  michael jennifer jordan hunter internet secret changeme default login access mustang batman
  metalworks metalaluminum aluminium aluminum ethiopia addisababa addis habesha selam amharic
  ethiopian abyssinia owner finance staff viewer manager company business`
    .split(/\s+/)
    .filter(Boolean)
);

/** Why a password is not acceptable, or null if it is. */
export function passwordProblem(password: string, context: { email?: string; name?: string } = {}): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) return 'That password is too long (72 bytes at most).';
  const lower = password.toLowerCase();
  const core = lower.replace(/[\d\W_]+$/u, '');
  if (COMMON.has(lower) || COMMON.has(core)) return 'That password is too common. Choose something less predictable.';
  if (/^(.)\1+$/u.test(password)) return 'Do not repeat one character.';
  if (/^\d+$/u.test(password)) return 'Use letters as well as numbers.';
  const sequences = '0123456789abcdefghijklmnopqrstuvwxyzqwertyuiopasdfghjklzxcvbnm';
  if (sequences.includes(lower) || [...lower].reverse().join('') === lower) return 'Avoid simple sequences and mirrored passwords.';
  const local = context.email?.split('@')[0]?.toLowerCase();
  if (local && local.length >= 4 && lower.includes(local)) return 'Do not use your email address in the password.';
  for (const part of (context.name ?? '').toLowerCase().split(/\s+/)) {
    if (part.length >= 4 && lower.includes(part)) return 'Do not use your name in the password.';
  }
  return null;
}

export const hashPassword = (password: string) => bcrypt.hash(password, BCRYPT_ROUNDS);

// Compared against when the email matches no account, so a wrong email takes as long as
// a wrong password and response times don't reveal which emails exist
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password-for-timing-only', BCRYPT_ROUNDS);
export const verifyPassword = (password: string, hash: string | null) => bcrypt.compare(password, hash ?? DUMMY_HASH);
