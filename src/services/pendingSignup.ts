// Signup → Verify email (OTP) → Login, and Forgot password → Verify code → Reset password → Login: the email,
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

// Forgot password → Verify code → Reset password: the typed code, carried to the password page
// (memory only). The server checks it there, with the new password.
let pendingResetCode: string | null = null;
// The server turned that code down (wrong / expired / too many tries): shown on Verify code.
let resetCodeError: string | null = null;

export const setPendingResetCode = (code: string | null) => {
  pendingResetCode = code;
};

export const getPendingResetCode = () => pendingResetCode;

export const setResetCodeError = (message: string | null) => {
  resetCodeError = message;
};

/** Verify code: the server's message for the last code, once (then forgotten). */
export const takeResetCodeError = () => {
  const message = resetCodeError;
  resetCodeError = null;
  return message;
};
