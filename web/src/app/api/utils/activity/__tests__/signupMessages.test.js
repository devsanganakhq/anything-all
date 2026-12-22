import { test, expect } from "vitest";
import {
  ACCOUNT_EXISTS_MESSAGE,
  signUpErrorMessage,
  validateSignUp,
} from "../../../../account/signup/messages";

test("a refused sign-up says the account exists; bad input is explained first", () => {
  expect(signUpErrorMessage("CredentialsSignin")).toBe(ACCOUNT_EXISTS_MESSAGE);
  expect(signUpErrorMessage("Configuration")).toMatch(/went wrong/);
  expect(signUpErrorMessage()).toMatch(/went wrong/);
  expect(validateSignUp("golfer@example.com", "longenough")).toBeNull();
  expect(validateSignUp("  golfer@example.com ", "longenough")).toBeNull();
  expect(validateSignUp("", "longenough")).toMatch(/email and password/);
  expect(validateSignUp("golfer@example", "longenough")).toMatch(/valid email/);
  expect(validateSignUp("golfer@example.com", "short")).toMatch(/8 characters/);
});
