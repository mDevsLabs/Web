export const available = true

export async function resolveBinary() {
  return process.env.MAI_CODE_PTY_BIN || "mai-pty"
}
