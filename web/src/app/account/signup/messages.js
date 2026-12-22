export const ACCOUNT_EXISTS_MESSAGE =
  "An account with this email already exists. Log in instead, or use “Forgot password?” on the log in screen.";

// The same limits the credentials-signup provider enforces. Checking them here
// means that a refusal from the server can only mean the email is taken.
export function validateSignUp(email, password) {
  const address = String(email || "").trim();
  if (!address || !password) return "Please enter your email and password.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) || address.length > 254)
    return "Please enter a valid email address.";
  if (password.length < 8) return "Your password needs at least 8 characters.";
  if (password.length > 1024) return "That password is too long.";
  return null;
}

export function signUpErrorMessage(code) {
  return code === "CredentialsSignin"
    ? ACCOUNT_EXISTS_MESSAGE
    : "Something went wrong. Please try again.";
}
