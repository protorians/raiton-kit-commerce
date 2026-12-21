import type {KitCommerceKernel} from "../kernel.ts"
import {COMMERCE_ERRORS, CommerceError} from "../errors.ts"
import {assertNoCardData} from "./helpers.ts"
import type {PaymentCaptureInput, PaymentRefundInput, PaymentResult} from "../types.ts"

/**
 * Payment delegation. The kit never stores card data: only opaque tokens are
 * forwarded to the injected @raiton/payments hook. When no hook is injected
 * and `payments.provider` is "fake", a deterministic in-memory provider is
 * used for tests and demos.
 */
export class PaymentsService {
  constructor(private readonly kernel: KitCommerceKernel) {}

  async capture(input: PaymentCaptureInput): Promise<PaymentResult> {
    assertNoCardData(input, "payment")
    const hook = this.kernel.hooks.payments?.capture
    if (hook) {
      let result: PaymentResult
      try {
        result = await hook(input)
      } catch (error: any) {
        throw new CommerceError(COMMERCE_ERRORS.PAYMENT_FAILED, {
          provider: "hook",
          reason: "provider_error",
          message: error?.message ? String(error.message).slice(0, 200) : undefined,
        })
      }
      if (!result || result.success === false) {
        throw new CommerceError(COMMERCE_ERRORS.PAYMENT_FAILED, {
          provider: "hook",
          providerCode: result?.code ?? "DECLINED",
          providerMessage: result?.message ? String(result.message).slice(0, 200) : undefined,
        })
      }
      const reference = result.reference
        ?? (result as any).id
        ?? `hook_${input.checkoutId}`
      return {success: true, reference: String(reference)}
    }
    if (this.kernel.config.payments.provider === "hook") {
      throw new CommerceError(COMMERCE_ERRORS.PAYMENT_PROVIDER_MISSING, {
        hint: "Branchez @raiton/payments via hooks.payments.capture ou utilisez payments.provider = 'fake' pour les tests.",
      })
    }
    if (input.outcome === "fail" || input.token === "tok_fail" || input.token === "fail") {
      throw new CommerceError(COMMERCE_ERRORS.PAYMENT_FAILED, {provider: "fake", code: "DECLINED"})
    }
    return {success: true, reference: `fake_${input.checkoutId}`}
  }

  async refund(input: PaymentRefundInput): Promise<PaymentResult> {
    assertNoCardData(input, "refund")
    const hook = this.kernel.hooks.payments?.refund
    if (hook) {
      let result: PaymentResult
      try {
        result = await hook(input)
      } catch (error: any) {
        throw new CommerceError(COMMERCE_ERRORS.PAYMENT_FAILED, {
          provider: "hook",
          reason: "refund_error",
          message: error?.message ? String(error.message).slice(0, 200) : undefined,
        })
      }
      if (!result || result.success === false) {
        throw new CommerceError(COMMERCE_ERRORS.PAYMENT_FAILED, {
          provider: "hook",
          providerCode: result?.code ?? "REFUND_DECLINED",
          providerMessage: result?.message ? String(result.message).slice(0, 200) : undefined,
        })
      }
      return {success: true, reference: String(result.reference ?? (result as any).id ?? `hook_refund_${input.orderId}`)}
    }
    if (this.kernel.config.payments.provider === "hook") {
      throw new CommerceError(COMMERCE_ERRORS.PAYMENT_PROVIDER_MISSING, {
        hint: "Branchez @raiton/payments via hooks.payments.refund.",
      })
    }
    return {
      success: true,
      reference: `fake_refund_${input.orderId}_${input.returnId ?? "cancel"}_${input.amount}`,
    }
  }
}
