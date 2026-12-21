/**
 * Stable public error catalogue of @raiton/kit-commerce.
 *
 * Codes are stable across releases and safe to expose to API clients. The
 * default message is French. HTTP statuses are coherent with the Raiton
 * error catalogue.
 */
export interface CommerceErrorDefinition {
  code: string
  status: number
  message: string
  docsUrl?: string
}

const DOCS = "https://github.com/protorians/raiton-kit-commerce/blob/main/docs/errors.md"

function define(code: string, status: number, message: string): CommerceErrorDefinition {
  return {code, status, message, docsUrl: `${DOCS}#${code.toLowerCase()}`}
}

export const COMMERCE_ERRORS = {
  CONFIG_INVALID: define("COMMERCE_CONFIG_INVALID", 500, "La configuration commerce est invalide."),
  CONTRACT_INCOMPATIBLE: define("COMMERCE_CONTRACT_INCOMPATIBLE", 500, "Le contrat du kit commerce est incompatible avec cette version du runtime."),
  CAPABILITY_UNKNOWN: define("COMMERCE_CAPABILITY_UNKNOWN", 500, "La capacité commerce demandée est inconnue."),
  CAPABILITY_DEPENDENCY: define("COMMERCE_CAPABILITY_DEPENDENCY", 500, "Une dépendance de capacité commerce est manquante."),
  CAPABILITY_DISABLED: define("COMMERCE_CAPABILITY_DISABLED", 403, "Cette capacité commerce est désactivée."),
  SECRET_MISSING: define("COMMERCE_SECRET_MISSING", 500, "Un secret requis est absent de l'environnement."),
  ADAPTER_MISSING: define("COMMERCE_ADAPTER_MISSING", 500, "Aucun adaptateur de persistance commerce n'est configuré."),
  ADAPTER_INCOMPLETE: define("COMMERCE_ADAPTER_INCOMPLETE", 500, "L'adaptateur de persistance commerce est incomplet."),
  TENANT_REQUIRED: define("COMMERCE_TENANT_REQUIRED", 403, "Un tenant est requis pour cette opération."),
  TENANT_FORBIDDEN: define("COMMERCE_TENANT_FORBIDDEN", 403, "Accès refusé."),
  PERMISSION_DENIED: define("COMMERCE_PERMISSION_DENIED", 403, "Permission refusée."),
  QUOTA_EXCEEDED: define("COMMERCE_QUOTA_EXCEEDED", 429, "Le quota commerce est atteint."),
  VALIDATION_FAILED: define("COMMERCE_VALIDATION_FAILED", 422, "La requête commerce est invalide."),
  IDEMPOTENCY_CONFLICT: define("COMMERCE_IDEMPOTENCY_CONFLICT", 409, "Cette opération a déjà été traitée avec un autre contenu."),
  PCI_VIOLATION: define("COMMERCE_PCI_VIOLATION", 422, "Les données de carte ne sont jamais acceptées ni stockées par le kit."),
  CURRENCY_MISMATCH: define("COMMERCE_CURRENCY_MISMATCH", 422, "La devise ne correspond pas à celle attendue."),
  PRODUCT_NOT_FOUND: define("COMMERCE_PRODUCT_NOT_FOUND", 404, "Produit introuvable."),
  PRODUCT_CONFLICT: define("COMMERCE_PRODUCT_CONFLICT", 409, "Un produit existe déjà avec ce slug."),
  PRODUCT_INVALID: define("COMMERCE_PRODUCT_INVALID", 422, "Le produit est invalide."),
  PRODUCT_NOT_PUBLISHABLE: define("COMMERCE_PRODUCT_NOT_PUBLISHABLE", 422, "Le produit ne peut pas être publié sans variante active et tarifée."),
  VARIANT_NOT_FOUND: define("COMMERCE_VARIANT_NOT_FOUND", 404, "Variante introuvable."),
  VARIANT_CONFLICT: define("COMMERCE_VARIANT_CONFLICT", 409, "Une variante existe déjà avec ce SKU."),
  VARIANT_INVALID: define("COMMERCE_VARIANT_INVALID", 422, "La variante est invalide."),
  VARIANT_UNAVAILABLE: define("COMMERCE_VARIANT_UNAVAILABLE", 409, "Cette variante n'est plus disponible."),
  CATEGORY_NOT_FOUND: define("COMMERCE_CATEGORY_NOT_FOUND", 404, "Catégorie introuvable."),
  CATEGORY_CONFLICT: define("COMMERCE_CATEGORY_CONFLICT", 409, "Une catégorie existe déjà avec ce slug."),
  CATEGORY_CYCLE: define("COMMERCE_CATEGORY_CYCLE", 422, "La hiérarchie des catégories contient un cycle."),
  CART_NOT_FOUND: define("COMMERCE_CART_NOT_FOUND", 404, "Panier introuvable."),
  CART_NOT_ACTIVE: define("COMMERCE_CART_NOT_ACTIVE", 409, "Ce panier n'est plus actif."),
  CART_LINE_NOT_FOUND: define("COMMERCE_CART_LINE_NOT_FOUND", 404, "Ligne de panier introuvable."),
  CART_LIMIT: define("COMMERCE_CART_LIMIT", 422, "La limite de lignes ou de quantité du panier est atteinte."),
  CART_EMPTY: define("COMMERCE_CART_EMPTY", 422, "Le panier est vide."),
  INVENTORY_INVALID: define("COMMERCE_INVENTORY_INVALID", 422, "L'opération de stock est invalide."),
  INVENTORY_NOT_FOUND: define("COMMERCE_INVENTORY_NOT_FOUND", 404, "Stock introuvable pour cette variante."),
  INSUFFICIENT_STOCK: define("COMMERCE_INSUFFICIENT_STOCK", 409, "Stock insuffisant pour cette opération."),
  RESERVATION_NOT_FOUND: define("COMMERCE_RESERVATION_NOT_FOUND", 404, "Réservation de stock introuvable."),
  RESERVATION_NOT_ACTIVE: define("COMMERCE_RESERVATION_NOT_ACTIVE", 409, "Cette réservation de stock n'est plus active."),
  PROMOTION_NOT_FOUND: define("COMMERCE_PROMOTION_NOT_FOUND", 404, "Promotion introuvable."),
  PROMOTION_CONFLICT: define("COMMERCE_PROMOTION_CONFLICT", 409, "Une promotion existe déjà avec ce code."),
  PROMOTION_INVALID: define("COMMERCE_PROMOTION_INVALID", 422, "Le code promotionnel est invalide pour ce panier."),
  PROMOTION_EXPIRED: define("COMMERCE_PROMOTION_EXPIRED", 410, "Ce code promotionnel est expiré."),
  PROMOTION_EXHAUSTED: define("COMMERCE_PROMOTION_EXHAUSTED", 409, "Ce code promotionnel a atteint sa limite d'utilisation."),
  PROMOTION_INCOMPATIBLE: define("COMMERCE_PROMOTION_INCOMPATIBLE", 409, "Ces promotions sont incompatibles ou ne se cumulent pas."),
  PROMOTION_NOT_APPLIED: define("COMMERCE_PROMOTION_NOT_APPLIED", 404, "Ce code promotionnel n'est pas appliqué au panier."),
  TAX_RULE_NOT_FOUND: define("COMMERCE_TAX_RULE_NOT_FOUND", 404, "Règle de taxe introuvable."),
  TAX_RULE_CONFLICT: define("COMMERCE_TAX_RULE_CONFLICT", 409, "Une règle de taxe identique existe déjà."),
  TAX_RATE_MISSING: define("COMMERCE_TAX_RATE_MISSING", 422, "Aucun taux de taxe n'est configuré pour cette destination."),
  CHECKOUT_NOT_FOUND: define("COMMERCE_CHECKOUT_NOT_FOUND", 404, "Checkout introuvable."),
  CHECKOUT_NOT_ACTIVE: define("COMMERCE_CHECKOUT_NOT_ACTIVE", 409, "Ce checkout n'est plus actif."),
  CHECKOUT_EXPIRED: define("COMMERCE_CHECKOUT_EXPIRED", 410, "Ce checkout a expiré."),
  CHECKOUT_INVALID: define("COMMERCE_CHECKOUT_INVALID", 422, "Le checkout est invalide."),
  CHECKOUT_SHIPPING_REQUIRED: define("COMMERCE_CHECKOUT_SHIPPING_REQUIRED", 422, "Une option de livraison est requise pour démarrer le checkout."),
  PRICE_CHANGED: define("COMMERCE_PRICE_CHANGED", 409, "Le prix ou le total du panier a changé depuis le démarrage du checkout."),
  SHIPPING_OPTION_NOT_FOUND: define("COMMERCE_SHIPPING_OPTION_NOT_FOUND", 404, "Option de livraison introuvable ou indisponible pour cette destination."),
  SHIPPING_OPTION_CONFLICT: define("COMMERCE_SHIPPING_OPTION_CONFLICT", 409, "Une option de livraison existe déjà avec ce code."),
  SHIPMENT_NOT_FOUND: define("COMMERCE_SHIPMENT_NOT_FOUND", 404, "Expédition introuvable."),
  SHIPMENT_INVALID_TRANSITION: define("COMMERCE_SHIPMENT_INVALID_TRANSITION", 409, "Transition de statut d'expédition invalide."),
  PAYMENT_FAILED: define("COMMERCE_PAYMENT_FAILED", 402, "Le paiement a échoué."),
  PAYMENT_PROVIDER_MISSING: define("COMMERCE_PAYMENT_PROVIDER_MISSING", 500, "Le fournisseur de paiement configuré est indisponible."),
  ORDER_NOT_FOUND: define("COMMERCE_ORDER_NOT_FOUND", 404, "Commande introuvable."),
  ORDER_NOT_CANCELLABLE: define("COMMERCE_ORDER_NOT_CANCELLABLE", 409, "Cette commande ne peut plus être annulée."),
  ORDER_INVALID_TRANSITION: define("COMMERCE_ORDER_INVALID_TRANSITION", 409, "Transition de statut de commande invalide."),
  RETURN_NOT_FOUND: define("COMMERCE_RETURN_NOT_FOUND", 404, "Retour introuvable."),
  RETURN_NOT_ELIGIBLE: define("COMMERCE_RETURN_NOT_ELIGIBLE", 409, "Cette commande n'est pas éligible à un retour."),
  RETURN_WINDOW_EXPIRED: define("COMMERCE_RETURN_WINDOW_EXPIRED", 409, "La fenêtre de retour est dépassée."),
  RETURN_INVALID: define("COMMERCE_RETURN_INVALID", 422, "La demande de retour est invalide."),
  RETURN_INVALID_STATE: define("COMMERCE_RETURN_INVALID_STATE", 409, "Cette action n'est pas autorisée dans l'état actuel du retour."),
  HOOK_FAILED: define("COMMERCE_HOOK_FAILED", 502, "Un hook externe du kit commerce a échoué."),
  NOT_IMPLEMENTED: define("COMMERCE_NOT_IMPLEMENTED", 501, "Cette opération n'est pas encore implémentée."),
} as const

export type CommerceErrorCode = (typeof COMMERCE_ERRORS)[keyof typeof COMMERCE_ERRORS]["code"]

export class CommerceError extends Error {
  public readonly code: string
  public readonly status: number
  public readonly details?: Record<string, unknown>
  public readonly docsUrl: string

  constructor(
    definition: CommerceErrorDefinition | string,
    details?: Record<string, unknown>,
    message?: string,
  ) {
    const resolved = typeof definition === "string"
      ? Object.values(COMMERCE_ERRORS).find(error => error.code === definition) ?? COMMERCE_ERRORS.NOT_IMPLEMENTED
      : definition
    const hint = details?.hint ? ` ${String(details.hint)}` : ""
    super(message ?? `${resolved.message}${hint}`)
    this.name = "CommerceError"
    this.code = resolved.code
    this.status = resolved.status
    this.details = details
    this.docsUrl = resolved.docsUrl ?? DOCS
  }

  toJSON(): Record<string, unknown> {
    return {
      error: true,
      code: this.code,
      status: this.status,
      statusCode: this.status,
      message: this.message,
      ...(this.details ? {details: this.details} : {}),
      docsUrl: this.docsUrl,
    }
  }
}

export function isCommerceError(error: unknown): error is CommerceError {
  return error instanceof CommerceError
    || Boolean(error && typeof error === "object" && (error as any).name === "CommerceError" && typeof (error as any).code === "string")
}

export function commerceErrorFor(code: string): CommerceErrorDefinition {
  return Object.values(COMMERCE_ERRORS).find(error => error.code === code) ?? COMMERCE_ERRORS.NOT_IMPLEMENTED
}
