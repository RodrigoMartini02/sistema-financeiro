/** Only operation labels belong in authentication logs; errors can contain SQL parameters or provider payloads. */
export type AuthOperation =
  | 'login'
  | 'registration'
  | 'company-lookup'
  | 'forgot-password'
  | 'verify-recovery-code'
  | 'reset-password'
  | 'update-profile'
  | 'read-profile-email'
  | 'request-profile-email'
  | 'confirm-profile-email'
  | 'profile-email-notification'
  | 'update-dependent'
  | 'google'
  | 'google-registration'
  | 'recovery-email'
  | 'authenticate'
  | 'create-admin';

export function logAuthFailure(operation: AuthOperation): void {
  console.error('[Tenders auth] Unexpected failure:', { operation });
}
