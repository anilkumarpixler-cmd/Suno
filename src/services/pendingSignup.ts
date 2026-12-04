// Signup → Verify email (OTP) → Login, and Forgot password → Reset password → Login: the email,
// carried between those screens (in memory only; nothing secret: no password, no tokens).
let pendingEmail: string | null = null;

/** Signup just created this account: the OTP screen shows it, Login fills it in. */
export const setPendingEmail = (email: string | null) => {
  pendingEmail = email;
};

/** The email the OTP screen is for (null: none, the screen goes back to Signup). */
export const getPendingEmail = () => pendingEmail;

/** Login: the email to fill in once (then forgotten). */
export const takePendingEmail = () => {
  const email = pendingEmail;
  pendingEmail = null;
  return email;
};
