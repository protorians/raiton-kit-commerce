[English](./errors.md) | **Français**

# Catalogue d'erreurs — @raiton/kit-commerce

Chaque erreur publique expose un code stable `COMMERCE_*`, un message français par défaut, un statut HTTP et une ancre de documentation. Les codes ne révèlent jamais l'existence d'un enregistrement ou d'un tenant.

| Code | Statut | Signification | Remédiation |
|---|---|---|---|
| `COMMERCE_CONFIG_INVALID` | 500 | La configuration commerce est invalide. | Corrigez les champs signalés ; exécutez `raiton kit-commerce doctor`. |
| `COMMERCE_CONTRACT_INCOMPATIBLE` | 500 | Le contrat du kit commerce est incompatible avec cette version du runtime. | Suivez le guide de migration et alignez `configVersion`. |
| `COMMERCE_CAPABILITY_UNKNOWN` | 500 | La capacitÃ© commerce demandÃ©e est inconnue. | Utilisez un identifiant, un code à 3 chiffres ou un alias de `CAPABILITIES`. |
| `COMMERCE_CAPABILITY_DEPENDENCY` | 500 | Une dÃ©pendance de capacitÃ© commerce est manquante. | Activez la capacité requise (dépendances fail-closed). |
| `COMMERCE_CAPABILITY_DISABLED` | 403 | Cette capacitÃ© commerce est dÃ©sactivÃ©e. | Activez-la dans la configuration ou via `raiton kit-commerce init`. |
| `COMMERCE_SECRET_MISSING` | 500 | Un secret requis est absent de l'environnement. | Définissez `COMMERCE_SIGNING_KEY` et `COMMERCE_ENCRYPTION_KEY`, ou injectez les secrets. |
| `COMMERCE_ADAPTER_MISSING` | 500 | Aucun adaptateur de persistance commerce n'est configurÃ©. | Fournissez l'adaptateur mémoire, un adaptateur généré ou montez le plugin. |
| `COMMERCE_ADAPTER_INCOMPLETE` | 500 | L'adaptateur de persistance commerce est incomplet. | Implémentez les opérations manquantes nommées ; régénérez l'adaptateur. |
| `COMMERCE_TENANT_REQUIRED` | 403 | Un tenant est requis pour cette opÃ©ration. | Résolvez le tenant côté serveur en mode multi-tenant. |
| `COMMERCE_TENANT_FORBIDDEN` | 403 | AccÃ¨s refusÃ©. | Résolvez le tenant côté serveur en mode multi-tenant. |
| `COMMERCE_PERMISSION_DENIED` | 403 | Permission refusÃ©e. | Authentifiez-vous et utilisez un rôle ou scope autorisé. |
| `COMMERCE_QUOTA_EXCEEDED` | 429 | Le quota commerce est atteint. | Inspectez la dimension dans les détails et augmentez les quotas si voulu. |
| `COMMERCE_VALIDATION_FAILED` | 422 | La requÃªte commerce est invalide. | Corrigez le champ signalé. |
| `COMMERCE_IDEMPOTENCY_CONFLICT` | 409 | Cette opÃ©ration a dÃ©jÃ  Ã©tÃ© traitÃ©e avec un autre contenu. | Réutilisez la clé ou le résultat d'origine. |
| `COMMERCE_PCI_VIOLATION` | 422 | Les donnÃ©es de carte ne sont jamais acceptÃ©es ni stockÃ©es par le kit. | Consultez les détails de l'erreur et corrigez la requête. |
| `COMMERCE_CURRENCY_MISMATCH` | 422 | La devise ne correspond pas Ã  celle attendue. | Consultez les détails de l'erreur et corrigez la requête. |
| `COMMERCE_PRODUCT_NOT_FOUND` | 404 | Produit introuvable. | Vérifiez l'identifiant et le périmètre effectif. |
| `COMMERCE_PRODUCT_CONFLICT` | 409 | Un produit existe dÃ©jÃ  avec ce slug. | Utilisez un identifiant distinct ou mettez à jour l'enregistrement existant. |
| `COMMERCE_PRODUCT_INVALID` | 422 | Le produit est invalide. | Corrigez les champs signalés. |
| `COMMERCE_PRODUCT_NOT_PUBLISHABLE` | 422 | Le produit ne peut pas Ãªtre publiÃ© sans variante active et tarifÃ©e. | Consultez les détails de l'erreur et corrigez la requête. |
| `COMMERCE_VARIANT_NOT_FOUND` | 404 | Variante introuvable. | Vérifiez l'identifiant et le périmètre effectif. |
| `COMMERCE_VARIANT_CONFLICT` | 409 | Une variante existe dÃ©jÃ  avec ce SKU. | Utilisez un identifiant distinct ou mettez à jour l'enregistrement existant. |
| `COMMERCE_VARIANT_INVALID` | 422 | La variante est invalide. | Corrigez les champs signalés. |
| `COMMERCE_VARIANT_UNAVAILABLE` | 409 | Cette variante n'est plus disponible. | Choisissez une autre option ou attendez la disponibilité. |
| `COMMERCE_CATEGORY_NOT_FOUND` | 404 | CatÃ©gorie introuvable. | Vérifiez l'identifiant et le périmètre effectif. |
| `COMMERCE_CATEGORY_CONFLICT` | 409 | Une catÃ©gorie existe dÃ©jÃ  avec ce slug. | Utilisez un identifiant distinct ou mettez à jour l'enregistrement existant. |
| `COMMERCE_CATEGORY_CYCLE` | 422 | La hiÃ©rarchie des catÃ©gories contient un cycle. | Consultez les détails de l'erreur et corrigez la requête. |
| `COMMERCE_CART_NOT_FOUND` | 404 | Panier introuvable. | Vérifiez l'identifiant et le périmètre effectif. |
| `COMMERCE_CART_NOT_ACTIVE` | 409 | Ce panier n'est plus actif. | Consultez les détails de l'erreur et corrigez la requête. |
| `COMMERCE_CART_LINE_NOT_FOUND` | 404 | Ligne de panier introuvable. | Vérifiez l'identifiant et le périmètre effectif. |
| `COMMERCE_CART_LIMIT` | 422 | La limite de lignes ou de quantitÃ© du panier est atteinte. | Consultez les détails de l'erreur et corrigez la requête. |
| `COMMERCE_CART_EMPTY` | 422 | Le panier est vide. | Consultez les détails de l'erreur et corrigez la requête. |
| `COMMERCE_INVENTORY_INVALID` | 422 | L'opÃ©ration de stock est invalide. | Corrigez les champs signalés. |
| `COMMERCE_INVENTORY_NOT_FOUND` | 404 | Stock introuvable pour cette variante. | Vérifiez l'identifiant et le périmètre effectif. |
| `COMMERCE_INSUFFICIENT_STOCK` | 409 | Stock insuffisant pour cette opÃ©ration. | Consultez les détails de l'erreur et corrigez la requête. |
| `COMMERCE_RESERVATION_NOT_FOUND` | 404 | RÃ©servation de stock introuvable. | Vérifiez l'identifiant et le périmètre effectif. |
| `COMMERCE_RESERVATION_NOT_ACTIVE` | 409 | Cette rÃ©servation de stock n'est plus active. | Consultez les détails de l'erreur et corrigez la requête. |
| `COMMERCE_PROMOTION_NOT_FOUND` | 404 | Promotion introuvable. | Vérifiez l'identifiant et le périmètre effectif. |
| `COMMERCE_PROMOTION_CONFLICT` | 409 | Une promotion existe dÃ©jÃ  avec ce code. | Utilisez un identifiant distinct ou mettez à jour l'enregistrement existant. |
| `COMMERCE_PROMOTION_INVALID` | 422 | Le code promotionnel est invalide pour ce panier. | Corrigez les champs signalés. |
| `COMMERCE_PROMOTION_EXPIRED` | 410 | Ce code promotionnel est expirÃ©. | Créez un nouvel enregistrement ou renouvelez-le. |
| `COMMERCE_PROMOTION_EXHAUSTED` | 409 | Ce code promotionnel a atteint sa limite d'utilisation. | Consultez les détails de l'erreur et corrigez la requête. |
| `COMMERCE_PROMOTION_INCOMPATIBLE` | 409 | Ces promotions sont incompatibles ou ne se cumulent pas. | Consultez les détails de l'erreur et corrigez la requête. |
| `COMMERCE_PROMOTION_NOT_APPLIED` | 404 | Ce code promotionnel n'est pas appliquÃ© au panier. | Consultez les détails de l'erreur et corrigez la requête. |
| `COMMERCE_TAX_RULE_NOT_FOUND` | 404 | RÃ¨gle de taxe introuvable. | Vérifiez l'identifiant et le périmètre effectif. |
| `COMMERCE_TAX_RULE_CONFLICT` | 409 | Une rÃ¨gle de taxe identique existe dÃ©jÃ . | Utilisez un identifiant distinct ou mettez à jour l'enregistrement existant. |
| `COMMERCE_TAX_RATE_MISSING` | 422 | Aucun taux de taxe n'est configurÃ© pour cette destination. | Fournissez la valeur ou le consentement requis. |
| `COMMERCE_CHECKOUT_NOT_FOUND` | 404 | Checkout introuvable. | Vérifiez l'identifiant et le périmètre effectif. |
| `COMMERCE_CHECKOUT_NOT_ACTIVE` | 409 | Ce checkout n'est plus actif. | Consultez les détails de l'erreur et corrigez la requête. |
| `COMMERCE_CHECKOUT_EXPIRED` | 410 | Ce checkout a expirÃ©. | Créez un nouvel enregistrement ou renouvelez-le. |
| `COMMERCE_CHECKOUT_INVALID` | 422 | Le checkout est invalide. | Corrigez les champs signalés. |
| `COMMERCE_CHECKOUT_SHIPPING_REQUIRED` | 422 | Une option de livraison est requise pour dÃ©marrer le checkout. | Fournissez la valeur ou le consentement requis. |
| `COMMERCE_PRICE_CHANGED` | 409 | Le prix ou le total du panier a changÃ© depuis le dÃ©marrage du checkout. | Consultez les détails de l'erreur et corrigez la requête. |
| `COMMERCE_SHIPPING_OPTION_NOT_FOUND` | 404 | Option de livraison introuvable ou indisponible pour cette destination. | Vérifiez l'identifiant et le périmètre effectif. |
| `COMMERCE_SHIPPING_OPTION_CONFLICT` | 409 | Une option de livraison existe dÃ©jÃ  avec ce code. | Utilisez un identifiant distinct ou mettez à jour l'enregistrement existant. |
| `COMMERCE_SHIPMENT_NOT_FOUND` | 404 | ExpÃ©dition introuvable. | Vérifiez l'identifiant et le périmètre effectif. |
| `COMMERCE_SHIPMENT_INVALID_TRANSITION` | 409 | Transition de statut d'expÃ©dition invalide. | Vérifiez le statut courant avant de réessayer. |
| `COMMERCE_PAYMENT_FAILED` | 402 | Le paiement a Ã©chouÃ©. | Inspectez les détails et réessayez si approprié. |
| `COMMERCE_PAYMENT_PROVIDER_MISSING` | 500 | Le fournisseur de paiement configurÃ© est indisponible. | Fournissez la valeur ou le consentement requis. |
| `COMMERCE_ORDER_NOT_FOUND` | 404 | Commande introuvable. | Vérifiez l'identifiant et le périmètre effectif. |
| `COMMERCE_ORDER_NOT_CANCELLABLE` | 409 | Cette commande ne peut plus Ãªtre annulÃ©e. | Consultez les détails de l'erreur et corrigez la requête. |
| `COMMERCE_ORDER_INVALID_TRANSITION` | 409 | Transition de statut de commande invalide. | Vérifiez le statut courant avant de réessayer. |
| `COMMERCE_RETURN_NOT_FOUND` | 404 | Retour introuvable. | Vérifiez l'identifiant et le périmètre effectif. |
| `COMMERCE_RETURN_NOT_ELIGIBLE` | 409 | Cette commande n'est pas Ã©ligible Ã  un retour. | Consultez les détails de l'erreur et corrigez la requête. |
| `COMMERCE_RETURN_WINDOW_EXPIRED` | 409 | La fenÃªtre de retour est dÃ©passÃ©e. | Créez un nouvel enregistrement ou renouvelez-le. |
| `COMMERCE_RETURN_INVALID` | 422 | La demande de retour est invalide. | Corrigez les champs signalés. |
| `COMMERCE_RETURN_INVALID_STATE` | 409 | Cette action n'est pas autorisÃ©e dans l'Ã©tat actuel du retour. | Vérifiez le statut courant avant de réessayer. |
| `COMMERCE_HOOK_FAILED` | 502 | Un hook externe du kit commerce a Ã©chouÃ©. | Inspectez les détails et réessayez si approprié. |
| `COMMERCE_NOT_IMPLEMENTED` | 501 | Cette opÃ©ration n'est pas encore implÃ©mentÃ©e. | Utilisez une action supportée ou mettez à jour le paquet. |
