const commonPasswords = new Set([
  "password",
  "password1",
  "password12",
  "password123",
  "password1234",
  "12345678",
  "123456789",
  "1234567890",
  "123456789012",
  "qwerty123",
  "qwerty12345",
  "qwertyuiop",
  "letmein123",
  "welcome123",
  "changeme123",
  "iloveyou1",
  "admin12345",
  "geeksja123",
]);

/** Rules for new passwords on invite accept and reset. Sign-in still accepts older, shorter passwords. */
export function passwordProblem(password: string, email: string) {
  if (password.length < 12) return "Use at least 12 characters.";
  if (password.length > 128) return "Use 128 characters or fewer.";
  if (!/\d/.test(password)) return "Include a number.";
  const normalized = password.toLowerCase();
  const mailbox = email.trim().toLowerCase();
  const local = mailbox.split("@")[0] ?? "";
  if (mailbox && (normalized === mailbox || (local.length >= 3 && normalized === local))) {
    return "Don't use your email as the password.";
  }
  if (commonPasswords.has(normalized)) return "That password is too common.";
  return null;
}
