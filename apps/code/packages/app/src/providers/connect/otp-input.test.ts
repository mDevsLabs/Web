import { describe, expect, test } from "bun:test"
import { distributeOtpPaste, normalizeOtpDigits, OTP_CODE_LENGTH } from "./otp-input"

describe("otp-input helpers", () => {
  test("normalizes pasted codes by stripping spaces, hyphens and letters", () => {
    expect(normalizeOtpDigits("123 456")).toBe("123456")
    expect(normalizeOtpDigits("65-43-21")).toBe("654321")
    expect(normalizeOtpDigits("ab12cd34ef56gh")).toBe("123456")
    expect(normalizeOtpDigits("123456789")).toHaveLength(OTP_CODE_LENGTH)
  })

  test("distributes pasted OTP digits and detects auto-completion", () => {
    expect(distributeOtpPaste("", 0, "654 321")).toEqual({
      nextValue: "654321",
      nextFocusIndex: 5,
      completed: true,
    })

    expect(distributeOtpPaste("12", 2, "34")).toEqual({
      nextValue: "1234",
      nextFocusIndex: 4,
      completed: false,
    })

    expect(distributeOtpPaste("123", 1, "---")).toEqual({
      nextValue: "123",
      nextFocusIndex: 1,
      completed: false,
    })
  })
})
