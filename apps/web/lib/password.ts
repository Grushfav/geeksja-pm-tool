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

export type PasswordCheck = { id: string; label: string; met: boolean };

export function passwordChecks(password: string, email = ""): PasswordCheck[] {
  const normalized = password.toLowerCase();
  const mailbox = email.trim().toLowerCase();
  const local = mailbox.split("@")[0] ?? "";
  return [
    { id: "length", label: "At least 12 characters", met: password.length >= 12 },
    { id: "number", label: "One number", met: /\d/.test(password) },
    {
      id: "email",
      label: "Not your email",
      met: password.length > 0 && normalized !== mailbox && !(local.length >= 3 && normalized === local),
    },
    { id: "common", label: "Not a common password", met: password.length > 0 && !commonPasswords.has(normalized) },
  ];
}

export function passwordProblem(password: string, email = "") {
  const failed = passwordChecks(password, email).find((check) => !check.met);
  if (!failed) return null;
  if (failed.id === "length") return "Use at least 12 characters.";
  if (failed.id === "number") return "Include a number.";
  if (failed.id === "email") return "Don't use your email as the password.";
  return "That password is too common.";
}
