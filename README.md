# 6995Lib

Inventory-aware Onshape parts library for Team 6995, built on the same visual and interaction model as [FRCDesignApp](https://github.com/frcdesign/FRCDesignApp).

It behaves like a team-local FRCDesignLib-style inserter:

- Load the complete FRCDesignLib catalog JSON, including official part thumbnails.
- Import inventory from a CSV file or a published Google Sheets CSV URL.
- Browse by category, search, and insert parts from an Onshape side panel.
- Parts with `stock = 0` render faded grey.
- In-stock inserts subtract 1 from the shared counter.
- Out-of-stock inserts add the part to `Need To Order` with the vendor link from the CSV.
- Order list can be adjusted, resolved, or exported as CSV.

## Run Locally

```bash
npm install
npm run dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000).

`npm run dev` builds the React/Blueprint frontend and serves it through the local inventory backend. The app stores shared state in `data/state.json`. That file is intentionally git-ignored so team inventory changes do not become code changes.

## FRCDesignApp Base

The frontend mirrors FRCDesignApp's core panel pattern:

- Blueprint navbar with the green FRCDesign book icon, search, filters, settings, and insert target.
- Collapsible `Favorites`, library/category, and `Need To Order` sections.
- FRCDesign-style document/category cards and element cards.
- Insert/derive dialog with preview, configuration-ready controls, favorite button, and assembly fasten toggle.

The backend remains a lightweight Node service instead of FRCDesignApp's Flask + Firestore stack, because 6995Lib needs a team inventory CSV/Sheet source and shared stock counters rather than a public library database.

## Full FRCDesignLib Catalog And Images

The FRCDesignApp GitHub repo contains the app code. The live catalog data and image URLs come from FRCDesignApp's library API and Firestore storage, so the full part list is loaded separately.

In the settings dialog, use one of these catalog options:

- **Sync**: fetch a FRCDesignApp `/api/library/frc-design-lib` JSON URL.
- **Import catalog**: paste or upload a saved `LibraryOut` JSON payload from FRCDesignApp.
- **Cache**: reload the last synced catalog from `data/frcdesignlib-catalog.json`.

The catalog import stores every official part with its thumbnail, source Onshape IDs, category, vendor, and default stock `0`. Your team CSV or Google Sheet is then overlaid onto that catalog, matching rows by `id`, `partNumber`, `sku`, or `name`, so the sheet only needs to list parts your team owns.

The same API is available directly:

```bash
curl -s -X POST http://127.0.0.1:3000/api/catalog/frcdesignlib \
  -H "Content-Type: application/json" \
  --data @frcdesignlib-library.json
```

For server-side sync, set a URL and optional auth/cookie values before starting:

```bash
export FRC_DESIGN_APP_LIBRARY_URL="https://.../api/library/frc-design-lib"
export FRC_DESIGN_APP_COOKIE="frc-design-app=..."
npm run dev
```

## Shared Team Inventory Sheet

All users must open the same hosted 6995Lib server URL for stock counts to be shared. If one person runs a local server and another person runs a different local server, they will have different inventory state. The current ngrok URL works as a shared server while this machine and tunnel stay running; for season use, deploy the same app to one persistent host.

The settings dialog has a **Team Google Sheet** sync path. Paste the team sheet URL, then list each inventory tab as `Category=gid`:

```text
Wheels=1070467390
Belts=...
Motors=...
```

The sync endpoint reads each tab as CSV, overlays counts onto the FRCDesignLib catalog, and stores the shared result in `data/state.json`. It accepts flexible tab headers such as `Count`, `Vendor`, `Link`, and descriptive columns like `Wheel Type`, `OD`, `BORE`, and `DUROMETER`.

Direct API sync example:

```bash
curl -s -X POST http://127.0.0.1:3000/api/team-sheet/sync \
  -H "Content-Type: application/json" \
  --data '{"url":"https://docs.google.com/spreadsheets/d/1mo9tM3eOdrzmg7zfGKR338vVqsFaYFnu5NnLvCsaI0M/edit?gid=1070467390#gid=1070467390","tabs":"Wheels=1070467390"}'
```

Sheet sync is read-only. Inserts decrement the shared server state immediately. To write decrements back into Google Sheets too, add a small Google Apps Script or service-account writeback later.

## CSV / Google Sheets Format

Start with [public/sample-inventory.csv](/Users/solstirling/Documents/6995Lib/public/sample-inventory.csv).

Useful columns:

```csv
id,name,category,subcategory,stock,minimumStock,vendor,vendorUrl,partNumber,sku,description,thumbnailUrl,onshapeDocumentId,onshapeVersionId,onshapeElementId,onshapePartId,onshapeConfiguration,onshapeIsAssembly,onshapeWholePartStudio,tags
```

When using the full catalog, the most important team inventory columns are usually:

```csv
id,name,partNumber,sku,stock,minimumStock,vendorUrl,notes
```

For Google Sheets, use **File -> Share -> Publish to web**, publish the sheet as CSV, then paste that URL in the import dialog.

## Onshape Insert Setup

For local/internal use, set API credentials before starting the server:

```bash
export ONSHAPE_ACCESS_KEY="..."
export ONSHAPE_SECRET_KEY="..."
npm run dev
```

You can also use:

```bash
export ONSHAPE_OAUTH_TOKEN="..."
```

Assembly insertion is implemented through Onshape's `createInstance` API. Each CSV row needs source IDs for the library part:

- `onshapeDocumentId`
- `onshapeVersionId` or `onshapeMicroversionId`
- `onshapeElementId`
- `onshapePartId`, unless inserting a whole Part Studio or assembly

Part Studio insertion derives source Part Studios using the same Derived feature structure as FRCDesignApp when the catalog row includes a source microversion. You can still override it with an `onshapeFeatureJson` column containing a custom Feature API payload.

## Onshape Extension URL

Register this as an Onshape **Element right panel** extension for Part Studio and Assembly contexts. The action URL should include Onshape context parameters:

```text
Assembly:
https://YOUR_HOST/app?elementType=ASSEMBLY&documentId={$documentId}&instanceType={$workspaceOrVersion}&instanceId={$workspaceOrVersionId}&elementId={$elementId}&server=https://cad.onshape.com

Part Studio:
https://YOUR_HOST/app?elementType=PARTSTUDIO&documentId={$documentId}&instanceType={$workspaceOrVersion}&instanceId={$workspaceOrVersionId}&elementId={$elementId}&server=https://cad.onshape.com
```

During local development, use a tunnel such as ngrok or Cloudflare Tunnel because Onshape extensions must load an HTTPS URL.

## Dry Run Behavior

If the app is opened outside Onshape, lacks writable Onshape context, or has no credentials, inserts run in dry-run mode. Dry-run still updates inventory and the order list so the library workflow can be tested before wiring the CAD API.

## References

- [FRCDesignLib overview](https://dev.frcdesign.org/resources/frcdesignlib/)
- [Onshape app extensions](https://onshape-public.github.io/docs/app-dev/extensions/)
- [Onshape assembly createInstance API](https://onshape-public.github.io/docs/api-adv/assemblies/)
- [Onshape API key authentication](https://onshape-public.github.io/docs/auth/apikeys/)
