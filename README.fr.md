[English](./README.md) | **Français**

# @raiton/kit-commerce — Kit commerce

> Catalogue, panier, checkout, commandes, stock, livraison, retours, promotions et taxes.

**Famille** : Domain Kits  
**Framework cible** : Raiton `6.22.0-beta.48`  
**Version du paquet** : `0.1.0-beta.1`

## Démarrage rapide

```bash
bun add @raiton/kit-commerce
bunx raiton kit-commerce init --capabilities catalog,cart,checkout,orders,inventory,shipping,returns,promotions,taxes --orm drizzle
export COMMERCE_SIGNING_KEY="change-me"
export COMMERCE_ENCRYPTION_KEY="change-me"
bunx raiton kit-commerce doctor --json
```

```ts
import {
  KitCommerceRuntime,
  MemoryKitCommerceAdapter,
  createKitCommerceKernel,
} from "@raiton/kit-commerce"

const kernel = createKitCommerceKernel(
  {capabilities: ["catalog", "cart", "inventory"]},
  {adapter: new MemoryKitCommerceAdapter()},
)
KitCommerceRuntime.use(kernel)

const admin = {actorId: "admin-1"}
const product = await kernel.catalog.createProduct({
  slug: "mug", title: "Mug", description: "Ceramic mug", categoryIds: [], attributes: {},
}, admin)
const variant = await kernel.catalog.createVariant(product.id, {
  sku: "MUG-1", title: "Default", price: 2000, currency: "EUR", active: true, weightGrams: 300,
}, admin)
await kernel.catalog.publishProduct(product.id, admin)
await kernel.inventory.restock({variantId: variant.id, quantity: 10, threshold: 2}, admin)
const cart = await kernel.cart.createCart({currency: "EUR", destination: {country: "FR"}}, admin)
const withItem = await kernel.cart.addLine(cart.id, {variantId: variant.id, quantity: 1}, admin)
// withItem.totals reflect pricing, promotions and tax rules when those capabilities are active.
```

## Artifact Bridge

Le Kit est consommé via l'**Artifact Bridge** Raiton, chemin d'intégration par défaut. Son `package.json` déclare :

```json
"raiton": { "artifacts": "./source/artifacts.ts" }
```

Le bridge découvre et monte `KitCommercePlugin`, le contrôleur, les handlers CQRS, le serveur MCP, le resolver GraphQL, les jobs, les contrats HTTP, les outils agents, les ressources Studio et les événements de cycle de vie. Le code applicatif n'appelle pas `app.register(new KitCommercePlugin())` et ne câble aucune surface manuellement. Le plugin programmatique reste disponible via `@raiton/kit-commerce/plugin`.

## Objectif

`@raiton/kit-commerce` assemble une verticale commerce au-dessus des primitives Raiton : catalogue et variantes, panier, checkout, réservations de stock, livraison, commandes, retours, promotions et calcul de taxes. Il compose les modules écosystème optionnels (`@raiton/payments`, `@raiton/storage`, `@raiton/search`, `@raiton/notify`, `@raiton/workflow`, `@raiton/compliance`) via des hooks injectés et n'importe jamais statiquement un peer optionnel.

Ce n'est **pas** un remplacement complet des modules écosystème aval ; il les orchestre. Il ne réimplémente ni auth, ni files, ni événements, ni scheduler, ni contrats schema-first, ni stockage, ni recherche, ni notifications, ni paiements, ni conformité.

## Capacités

| Capacité | Ce qu'elle apporte | Dépend de | Surfaces |
|---|---|---|---|
| `foundation` | Noyau, configuration, adaptateur, plugin, diagnostic, CLI, audit et événements. | — (fondation implicite) | REST, MCP, Studio |
| `catalog` | Produits, variantes, catégories, attributs, médias et publication. | — (fondation implicite) | REST, MCP, Studio |
| `cart` | Panier, lignes, quantités, prix, promotions et persistance. | catalog | REST, MCP, Studio |
| `checkout` | Parcours de commande, adresses, livraison, paiement et confirmation. | cart | REST, MCP, Studio |
| `orders` | Commandes, lignes, statuts, annulations et historique. | checkout | REST, MCP, Studio |
| `inventory` | Stock, réservations, seuils, réapprovisionnement et synchronisation. | catalog | REST, MCP, Studio |
| `shipping` | Options, transporteurs, colis, suivi et livraison. | orders | REST, MCP, Studio |
| `returns` | Retours, remboursements, échanges et motifs. | orders | REST, MCP, Studio |
| `promotions` | Codes, règles, remises, limites et incompatibilités. | cart | REST, MCP, Studio |
| `taxes` | TVA, taxes locales, exonérations et calcul par destination. | checkout | REST, MCP, Studio |

Les dépendances sont fail-closed : activer une capacité sans ses prérequis lève `COMMERCE_CAPABILITY_DEPENDENCY`. Les codes (`001`, `002`, …) et alias sont normalisés vers les identifiants canoniques. `foundation` est toujours activée implicitement. Une capacité désactivée ne monte ni route, ni table, ni commande, ni outil MCP, ni ressource Studio et refuse les appels avec `COMMERCE_CAPABILITY_DISABLED`.

## Configuration

Le module lit `raiton-kit-commerce.config.json` (ou la clé `kitCommerce` / `commerce` de `raiton.config.*`). Les valeurs par défaut sont validées au démarrage :

```json
{
  "configVersion": 1,
  "capabilities": [
    "foundation",
    "catalog",
    "cart",
    "checkout",
    "orders",
    "inventory",
    "shipping",
    "returns",
    "promotions",
    "taxes"
  ],
  "multiTenant": false,
  "currency": "EUR",
  "taxes": {
    "pricesIncludeTax": false
  },
  "cart": {
    "maxLines": 100
  },
  "inventory": {
    "reservationTtlMinutes": 15
  },
  "persistence": {
    "dialect": "postgres",
    "directory": "source/commerce",
    "tablePrefix": "commerce_",
    "strategy": "row",
    "manifest": "raiton-kit-commerce.persistence.json"
  },
  "secrets": {
    "signingKeyEnv": "COMMERCE_SIGNING_KEY",
    "encryptionKeyEnv": "COMMERCE_ENCRYPTION_KEY"
  },
  "observability": {
    "logLevel": "info",
    "metrics": false,
    "traces": false
  }
}
```

- Les secrets viennent de `COMMERCE_SIGNING_KEY` et `COMMERCE_ENCRYPTION_KEY` ; la création du kernel les valide sauf `validateSecrets: false` explicite, et le plugin les valide lorsqu'il est activé.
- Toute valeur invalide échoue avec `COMMERCE_CONFIG_INVALID`.

## Comportements clés

- Les produits du catalogue sont créés en brouillon puis publiés explicitement ; les variantes portent SKU, prix, devise et règles de disponibilité.
- Les réservations de stock sont atomiques et décrémentent la quantité disponible ; la confirmation du checkout engage ou libère les réservations.
- Les totaux du panier recalculent prix, promotions et taxes de destination ; les promotions incompatibles ou épuisées sont refusées avec des codes stables.
- Le checkout valide adresse, option de livraison, changement de prix et stock avant de déléguer le paiement au hook injecté.
- Les commandes suivent des transitions explicites ; les retours appliquent éligibilité, fenêtre de retour et machine à états avec remboursements via le hook de paiement.

## Contrats et surfaces

- **CQRS** — une commande/requête et un handler par action dans `source/cqrs/contracts.ts` et `source/cqrs/handlers.ts` ; REST, GraphQL, MCP, agents, Studio et CLI délèguent aux mêmes méthodes de service.
- **REST** — contrats TypeBox schema-first dans `source/http/contracts.ts`, `*_HTTP_CONTRACTS` et contrôleur gardé avec `GET /commerce/health` public et routes JWT scopées.
- **GraphQL** — resolver gardé optionnel déléguant aux mêmes services et résolveur de contexte.
- **MCP & agents** — un outil MCP et un outil agent par capacité avec scopes explicites ; le serveur est aussi exposé via l'Artifact Bridge.
- **Studio** — ressources générées depuis les contrats publics.
- **Jobs** — descripteurs filtrés par capacité avec clés de déduplication, politique de retry, DLQ et timeout.
- **Persistence** — contrat d'adaptateur ORM-agnostique, adaptateur mémoire déterministe avec transactions snapshot, et générateur SQL/ORM multi-dialecte.
- **CLI** — `raiton kit-commerce init|seed|doctor|capabilities|generate` avec sortie lisible et JSON, codes de sortie stables, `--dry-run` et `--force`.

## Sécurité et conformité

- Configuration, capacités, dépendances, secrets et complétude de l'adaptateur échouent en mode fail-closed au démarrage.
- Chaque enregistrement est scopé par tenant en mode multi-tenant ; les enregistrements étrangers et absents renvoient la même erreur introuvable.
- Chaque action sensible écrit une preuve d'audit avec acteur, tenant, ressource, décision et corrélation ; secrets et PII sont expurgés des événements et métadonnées d'audit.
- Signature vault, preuve conformité, notifications, stockage et hooks fournisseurs sont optionnels et injectés ; les métriques sont opt-in et gratuites lorsqu'elles sont désactivées.
- Les tests déterministes injectent horloge, faux secrets et adaptateurs mémoire ; aucun vrai secret n'est versionné.

## Dépendances

Peers optionnels composés via des hooks injectés : `@raiton/payments`, `@raiton/storage`, `@raiton/search`, `@raiton/notify`, `@raiton/workflow`, `@raiton/compliance`. Les imports statiques de peers optionnels sont interdits.

## Tests

```bash
bun install
bun run typecheck
bun test tests
```

La suite déterministe couvre le socle, les capacités, l'isolation multi-tenant, les parcours métier, les codes d'erreur, les contrats, le plugin, la CLI et la persistance (42 tests, adaptateur mémoire, horloge injectée et faux secrets).

## Déploiement

- Montez le paquet via l'Artifact Bridge Raiton ; activez uniquement les capacités nécessaires.
- Générez et appliquez les migrations de persistance avec `raiton kit-commerce generate` ; utilisez l'adaptateur mémoire pour les tests et démos locales.
- Chargez les secrets de signature et chiffrement depuis votre gestionnaire de secrets ; ne les versionnez jamais.

## Documentation

- [Catalogue d'erreurs](./docs/errors.fr.md) / [Error catalogue](./docs/errors.md)
- [AGENTS.md](./AGENTS.md) et [llms.txt](./llms.txt) pour les agents
- [Changelog](./CHANGELOG.md)

## Licence

MIT
