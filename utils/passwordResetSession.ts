// In-memory store for temporary password reset authorization.
// Keeps short-lived resetToken out of URL navigation params and persistent AsyncStorage.

interface PasswordResetSession {
  email: string;
  resetToken: string;
}

let activeResetSession: PasswordResetSession | null = null;

export function setPasswordResetSession(session: PasswordResetSession): void {
  activeResetSession = {
    email: session.email,
    resetToken: session.resetToken,
  };
}

export function getPasswordResetSession(): PasswordResetSession | null {
  return activeResetSession ? { ...activeResetSession } : null;
}

export function clearPasswordResetSession(): void {
  activeResetSession = null;
}
