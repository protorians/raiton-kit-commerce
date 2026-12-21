**English** | [Français](./errors.fr.md)

# Error catalogue — @raiton/kit-commerce

Every public error exposes a stable `COMMERCE_*` code, a French default message, an HTTP status and a documentation anchor. Codes never reveal whether a record or tenant exists.

| Code | Status | Meaning | Remediation |
|---|---|---|---|
| `COMMERCE_CONFIG_INVALID` | 500 | Configuration is invalid. | Fix the reported fields; run `raiton kit-commerce doctor`. |
| `COMMERCE_CONTRACT_INCOMPATIBLE` | 500 | Configuration or contract version is incompatible with this runtime. | Follow the migration guide and align `configVersion`. |
| `COMMERCE_CAPABILITY_UNKNOWN` | 500 | Unknown capability. | Use an id, 3-digit code or alias from `CAPABILITIES`. |
| `COMMERCE_CAPABILITY_DEPENDENCY` | 500 | A capability dependency is missing. | Enable the required capability; dependencies are fail-closed. |
| `COMMERCE_CAPABILITY_DISABLED` | 403 | Capability is disabled. | Enable it in configuration or via `raiton kit-commerce init`. |
| `COMMERCE_SECRET_MISSING` | 500 | A required secret is absent. | Define `COMMERCE_SIGNING_KEY` and `COMMERCE_ENCRYPTION_KEY`, or inject secrets. |
| `COMMERCE_ADAPTER_MISSING` | 500 | No persistence adapter or kernel is configured. | Provide the memory adapter, a generated adapter, or mount the plugin. |
| `COMMERCE_ADAPTER_INCOMPLETE` | 500 | Adapter is incomplete or lacks a capability. | Implement the missing operations named in details; regenerate the adapter. |
| `COMMERCE_TENANT_REQUIRED` | 403 | A tenant is required for this operation. | Resolve the tenant server-side in multi-tenant mode. |
| `COMMERCE_TENANT_FORBIDDEN` | 403 | Tenant is missing or access is refused. | Resolve the tenant server-side in multi-tenant mode. |
| `COMMERCE_PERMISSION_DENIED` | 403 | Actor lacks permission for this action or resource. | Authenticate and use an authorized role or scope. |
| `COMMERCE_QUOTA_EXCEEDED` | 429 | Configured quota is reached. | Inspect the dimension in details and raise quotas if intended. |
| `COMMERCE_VALIDATION_FAILED` | 422 | Request is invalid. | Fix the reported field. |
| `COMMERCE_IDEMPOTENCY_CONFLICT` | 409 | Operation was already processed with different content. | Reuse the original key or result. |
| `COMMERCE_PCI_VIOLATION` | 422 | Payload contains forbidden cardholder data. | Use a payment token; never send raw card data. |
| `COMMERCE_CURRENCY_MISMATCH` | 422 | Currencies do not match. | Use accounts, rules or carts in the same currency. |
| `COMMERCE_PRODUCT_NOT_FOUND` | 404 | Product not found (or outside the effective scope). | Check the identifier and effective tenant scope. |
| `COMMERCE_PRODUCT_CONFLICT` | 409 | Product already exists or conflicts with an existing record. | Use a distinct identifier or update the existing record. |
| `COMMERCE_PRODUCT_INVALID` | 422 | Product is invalid. | Fix the reported fields. |
| `COMMERCE_PRODUCT_NOT_PUBLISHABLE` | 422 | Product cannot be published as-is. | Fix validation or accessibility issues first. |
| `COMMERCE_VARIANT_NOT_FOUND` | 404 | Variant not found (or outside the effective scope). | Check the identifier and effective tenant scope. |
| `COMMERCE_VARIANT_CONFLICT` | 409 | Variant already exists or conflicts with an existing record. | Use a distinct identifier or update the existing record. |
| `COMMERCE_VARIANT_INVALID` | 422 | Variant is invalid. | Fix the reported fields. |
| `COMMERCE_VARIANT_UNAVAILABLE` | 409 | Variant is unavailable. | Choose an active variant. |
| `COMMERCE_CATEGORY_NOT_FOUND` | 404 | Category not found (or outside the effective scope). | Check the identifier and effective tenant scope. |
| `COMMERCE_CATEGORY_CONFLICT` | 409 | Category already exists or conflicts with an existing record. | Use a distinct identifier or update the existing record. |
| `COMMERCE_CATEGORY_CYCLE` | 422 | Category hierarchy would contain a cycle. | Choose a parent outside the category subtree. |
| `COMMERCE_CART_NOT_FOUND` | 404 | Cart not found (or outside the effective scope). | Check the identifier and effective tenant scope. |
| `COMMERCE_CART_NOT_ACTIVE` | 409 | Cart is not active. | Create a new cart. |
| `COMMERCE_CART_LINE_NOT_FOUND` | 404 | Cart line not found (or outside the effective scope). | Check the identifier and effective tenant scope. |
| `COMMERCE_CART_LIMIT` | 422 | Cart line limit is reached. | Remove lines or raise `cart.maxLines`. |
| `COMMERCE_CART_EMPTY` | 422 | Cart is empty. | Add at least one line before checkout. |
| `COMMERCE_INVENTORY_INVALID` | 422 | Inventory is invalid. | Fix the reported fields. |
| `COMMERCE_INVENTORY_NOT_FOUND` | 404 | Inventory not found (or outside the effective scope). | Check the identifier and effective tenant scope. |
| `COMMERCE_INSUFFICIENT_STOCK` | 409 | Insufficient stock. | Restock or reduce the requested quantity. |
| `COMMERCE_RESERVATION_NOT_FOUND` | 404 | Reservation not found (or outside the effective scope). | Check the identifier and effective tenant scope. |
| `COMMERCE_RESERVATION_NOT_ACTIVE` | 409 | Reservation is not active. | Create or confirm an active reservation. |
| `COMMERCE_PROMOTION_NOT_FOUND` | 404 | Promotion not found (or outside the effective scope). | Check the identifier and effective tenant scope. |
| `COMMERCE_PROMOTION_CONFLICT` | 409 | Promotion already exists or conflicts with an existing record. | Use a distinct identifier or update the existing record. |
| `COMMERCE_PROMOTION_INVALID` | 422 | Promotion is invalid. | Fix the reported fields. |
| `COMMERCE_PROMOTION_EXPIRED` | 410 | Promotion has expired. | Create a new record or renew it. |
| `COMMERCE_PROMOTION_EXHAUSTED` | 409 | Promotion usage limit is exhausted. | Use another promotion or raise the limit. |
| `COMMERCE_PROMOTION_INCOMPATIBLE` | 409 | Promotion is incompatible with the cart or another promotion. | Remove conflicting promotions. |
| `COMMERCE_PROMOTION_NOT_APPLIED` | 404 | Promotion is not applied to the cart. | Apply the promotion before proceeding. |
| `COMMERCE_TAX_RULE_NOT_FOUND` | 404 | Tax rule not found (or outside the effective scope). | Check the identifier and effective tenant scope. |
| `COMMERCE_TAX_RULE_CONFLICT` | 409 | Tax rule already exists or conflicts with an existing record. | Use a distinct identifier or update the existing record. |
| `COMMERCE_TAX_RATE_MISSING` | 422 | No tax rule matches the destination. | Create a matching tax rule or exemption. |
| `COMMERCE_CHECKOUT_NOT_FOUND` | 404 | Checkout not found (or outside the effective scope). | Check the identifier and effective tenant scope. |
| `COMMERCE_CHECKOUT_NOT_ACTIVE` | 409 | Checkout is not active. | Start a new checkout. |
| `COMMERCE_CHECKOUT_EXPIRED` | 410 | Checkout has expired. | Create a new record or renew it. |
| `COMMERCE_CHECKOUT_INVALID` | 422 | Checkout is invalid. | Fix the reported fields. |
| `COMMERCE_CHECKOUT_SHIPPING_REQUIRED` | 422 | Checkout shipping is required. | Provide the required value. |
| `COMMERCE_PRICE_CHANGED` | 409 | Price changed since the cart was priced. | Refresh the cart and confirm the new price. |
| `COMMERCE_SHIPPING_OPTION_NOT_FOUND` | 404 | Shipping option not found (or outside the effective scope). | Check the identifier and effective tenant scope. |
| `COMMERCE_SHIPPING_OPTION_CONFLICT` | 409 | Shipping option already exists or conflicts with an existing record. | Use a distinct identifier or update the existing record. |
| `COMMERCE_SHIPMENT_NOT_FOUND` | 404 | Shipment not found (or outside the effective scope). | Check the identifier and effective tenant scope. |
| `COMMERCE_SHIPMENT_INVALID_TRANSITION` | 409 | Shipment status transition is not allowed. | Use a valid shipment lifecycle transition. |
| `COMMERCE_PAYMENT_FAILED` | 402 | Payment was declined or returned no result. | Retry payment or use another payment method. |
| `COMMERCE_PAYMENT_PROVIDER_MISSING` | 500 | No payment provider or hook is configured. | Configure the payments hook before confirming the operation. |
| `COMMERCE_ORDER_NOT_FOUND` | 404 | Order not found (or outside the effective scope). | Check the identifier and effective tenant scope. |
| `COMMERCE_ORDER_NOT_CANCELLABLE` | 409 | Order cannot be cancelled in its current state. | Check the order status or create a return. |
| `COMMERCE_ORDER_INVALID_TRANSITION` | 409 | Order status transition is not allowed. | Use the next valid status in the order lifecycle. |
| `COMMERCE_RETURN_NOT_FOUND` | 404 | Return not found (or outside the effective scope). | Check the identifier and effective tenant scope. |
| `COMMERCE_RETURN_NOT_ELIGIBLE` | 409 | Return is not eligible. | Check the eligibility rules in details. |
| `COMMERCE_RETURN_WINDOW_EXPIRED` | 409 | Return window has expired. | Create a new record or renew it. |
| `COMMERCE_RETURN_INVALID` | 422 | Return is invalid. | Fix the reported fields. |
| `COMMERCE_RETURN_INVALID_STATE` | 409 | This return transition is not allowed in the current state. | Check the return status before retrying. |
| `COMMERCE_HOOK_FAILED` | 502 | An external hook failed. | Check provider availability and retry per host policy. |
| `COMMERCE_NOT_IMPLEMENTED` | 501 | Operation is not implemented. | Use a supported action or upgrade the package. |
