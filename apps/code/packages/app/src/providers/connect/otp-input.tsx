import { For, onMount } from "solid-js"

export const OTP_CODE_LENGTH = 6

export function normalizeOtpDigits(raw: string, maxLength = OTP_CODE_LENGTH): string {
  return raw.replace(/\D+/g, "").slice(0, maxLength)
}

export function distributeOtpPaste(
  current: string,
  startIndex: number,
  pasted: string,
  length = OTP_CODE_LENGTH,
): { nextValue: string; nextFocusIndex: number; completed: boolean } {
  const existing = normalizeOtpDigits(current, length)
  const incoming = normalizeOtpDigits(pasted, length)
  const safeStart = Math.max(0, Math.min(length - 1, startIndex))

  if (!incoming) {
    return {
      nextValue: existing,
      nextFocusIndex: safeStart,
      completed: existing.length === length,
    }
  }

  if (incoming.length >= length) {
    const nextValue = incoming.slice(0, length)
    return {
      nextValue,
      nextFocusIndex: length - 1,
      completed: nextValue.length === length,
    }
  }

  const slots = Array.from({ length }, (_, idx) => existing[idx] ?? "")
  for (let i = 0; i < incoming.length && safeStart + i < length; i++) {
    slots[safeStart + i] = incoming[i] ?? ""
  }
  const nextValue = slots.join("").slice(0, length)
  return {
    nextValue,
    nextFocusIndex: Math.min(length - 1, safeStart + incoming.length),
    completed: nextValue.length === length,
  }
}

export function OtpInput6(props: {
  value: string
  onChange: (value: string) => void
  onComplete?: (code: string) => void
  disabled?: boolean
  autoFocus?: boolean
  error?: boolean
  ariaLabelPrefix?: string
}) {
  const refs: Array<HTMLInputElement | undefined> = Array.from({ length: OTP_CODE_LENGTH }, () => undefined)
  let lastAutoSubmitted = ""

  const slots = () => {
    const normalized = normalizeOtpDigits(props.value, OTP_CODE_LENGTH)
    return Array.from({ length: OTP_CODE_LENGTH }, (_, idx) => normalized[idx] ?? "")
  }

  const focusAt = (index: number) => {
    const clamped = Math.max(0, Math.min(OTP_CODE_LENGTH - 1, index))
    const el = refs[clamped]
    if (!el) return
    el.focus()
    el.select()
  }

  const commit = (nextValue: string, focusIndex?: number, allowSubmit = true) => {
    const normalized = normalizeOtpDigits(nextValue, OTP_CODE_LENGTH)
    if (normalized.length < OTP_CODE_LENGTH) {
      lastAutoSubmitted = ""
    }
    props.onChange(normalized)
    if (typeof focusIndex === "number") {
      queueMicrotask(() => focusAt(focusIndex))
    }
    if (allowSubmit && normalized.length === OTP_CODE_LENGTH && !props.disabled && normalized !== lastAutoSubmitted) {
      lastAutoSubmitted = normalized
      props.onComplete?.(normalized)
    }
  }

  onMount(() => {
    if (props.autoFocus) {
      queueMicrotask(() => focusAt(0))
    }
  })

  return (
    <div
      class="flex items-center justify-between gap-2"
      role="group"
      aria-label={props.ariaLabelPrefix ?? "Code à 6 chiffres"}
    >
      <For each={[0, 1, 2, 3, 4, 5]}>
        {(index) => (
          <input
            ref={(el) => {
              refs[index] = el
            }}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autocomplete={index === 0 ? "one-time-code" : "off"}
            maxLength={OTP_CODE_LENGTH}
            disabled={props.disabled}
            aria-label={`${props.ariaLabelPrefix ?? "Chiffre"} ${index + 1} sur ${OTP_CODE_LENGTH}`}
            value={slots()[index] ?? ""}
            class="h-11 w-10 sm:w-11 rounded-lg border bg-[var(--input-base)] text-center font-mono text-base font-medium text-v2-text-text-base transition-colors focus:outline-none focus:ring-2 focus:ring-v2-border-border-focus/40 disabled:opacity-50"
            classList={{
              "border-v2-state-border-danger": Boolean(props.error),
              "border-v2-border-border-base focus:border-v2-border-border-focus": !props.error,
            }}
            onFocus={(e) => {
              e.currentTarget.select()
            }}
            onInput={(e) => {
              const raw = e.currentTarget.value
              const digits = normalizeOtpDigits(raw, OTP_CODE_LENGTH)
              // Synchronise l'élément natif si l'utilisateur a saisi un caractère non numérique.
              if (digits.length <= 1) {
                const currentSlots = slots()
                currentSlots[index] = digits
                const next = currentSlots.join("")
                e.currentTarget.value = digits
                const nextFocus = digits ? Math.min(OTP_CODE_LENGTH - 1, index + 1) : index
                commit(next, digits && index < OTP_CODE_LENGTH - 1 ? nextFocus : undefined)
                return
              }
              const res = distributeOtpPaste(props.value, index, digits)
              e.currentTarget.value = res.nextValue[index] ?? ""
              commit(res.nextValue, res.nextFocusIndex)
            }}
            onPaste={(e) => {
              const pasted = e.clipboardData?.getData("text") ?? ""
              if (!pasted) return
              e.preventDefault()
              const res = distributeOtpPaste(props.value, index, pasted)
              commit(res.nextValue, res.nextFocusIndex)
            }}
            onKeyDown={(e) => {
              if (e.key === "Backspace") {
                const currentSlots = slots()
                if (!currentSlots[index] && index > 0) {
                  e.preventDefault()
                  currentSlots[index - 1] = ""
                  commit(currentSlots.join(""), index - 1, false)
                  return
                }
                if (currentSlots[index]) {
                  e.preventDefault()
                  currentSlots[index] = ""
                  commit(currentSlots.join(""), index, false)
                  return
                }
              } else if (e.key === "ArrowLeft" && index > 0) {
                e.preventDefault()
                focusAt(index - 1)
              } else if (e.key === "ArrowRight" && index < OTP_CODE_LENGTH - 1) {
                e.preventDefault()
                focusAt(index + 1)
              } else if (
                e.key === "Enter" &&
                normalizeOtpDigits(props.value).length === OTP_CODE_LENGTH &&
                !props.disabled
              ) {
                e.preventDefault()
                props.onComplete?.(normalizeOtpDigits(props.value))
              }
            }}
          />
        )}
      </For>
    </div>
  )
}
