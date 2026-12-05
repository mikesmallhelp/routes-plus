export function getAdminEmail(): string | null {
  const raw = process.env.ADMIN?.trim().toLowerCase();
  return raw ? raw : null;
}

export function isAdminEmail(email?: string | null): boolean {
  const adminEmail = getAdminEmail();
  if (!adminEmail || !email) return false;
  return email.trim().toLowerCase() === adminEmail;
}
