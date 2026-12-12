import { expect, test } from "bun:test"
import { Env } from "../src/env"

test("session environment omits server credentials", () => {
  const previousPassword = process.env.MAI_CODE_PASSWORD
  const previousLegacyPassword = process.env.MAI_CODE_SERVER_PASSWORD
  const previousValue = process.env.MAI_CODE_SESSION_ENV_TEST
  process.env.MAI_CODE_PASSWORD = "password"
  process.env.MAI_CODE_SERVER_PASSWORD = "legacy"
  process.env.MAI_CODE_SESSION_ENV_TEST = "included"

  const environment = Env.session()

  if (previousPassword === undefined) delete process.env.MAI_CODE_PASSWORD
  else process.env.MAI_CODE_PASSWORD = previousPassword
  if (previousLegacyPassword === undefined) delete process.env.MAI_CODE_SERVER_PASSWORD
  else process.env.MAI_CODE_SERVER_PASSWORD = previousLegacyPassword
  if (previousValue === undefined) delete process.env.MAI_CODE_SESSION_ENV_TEST
  else process.env.MAI_CODE_SESSION_ENV_TEST = previousValue

  expect(environment.MAI_CODE_PASSWORD).toBeUndefined()
  expect(environment.MAI_CODE_SERVER_PASSWORD).toBeUndefined()
  expect(environment.MAI_CODE_SESSION_ENV_TEST).toBe("included")
})
