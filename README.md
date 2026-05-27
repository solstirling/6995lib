# 6995Lib

Inventory-aware Onshape parts library for Team 6995, built on the same visual and interaction model as [FRCDesignApp](https://github.com/frcdesign/FRCDesignApp).

It behaves like a team-local FRCDesignLib-style inserter:

- Load the complete FRCDesignLib catalog, including official part thumbnails and configured/hidden library rows.
- Import inventory from a CSV file or a shared Google Sheet.
- Browse by category, search, and insert parts from an Onshape side panel.
- Parts with `stock = 0` render faded grey.
- In-stock inserts subtract 1 from the shared counter.
- Out-of-stock inserts add the part to `Need To Order` with the vendor link from the CSV.
- Configured FRCDesignLib items are grouped into one card with vendor and option menus.
- Order list can be adjusted, resolved, and pushed to a live Google Sheet tab.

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
- Collapsible library/category and `Need To Order` sections.
- FRCDesign-style document/category cards and element cards.
- Insert/derive dialog with preview, configuration-ready controls, favorite button, and assembly fasten toggle.

The backend remains a lightweight Node service instead of FRCDesignApp's Flask + Firestore stack, because 6995Lib needs a team inventory CSV/Sheet source and shared stock counters rather than a public library database.

## Full FRCDesignLib Catalog And Images

The FRCDesignApp GitHub repo contains the app code. The live catalog data and image URLs come from FRCDesignApp's library API and Firestore storage, so the full part list is loaded separately.

The user-facing settings dialog only needs the team Google Sheet link and CSV upload. Catalog sync remains an API/server concern so the side panel stays simple.

The catalog import stores every official part with its thumbnail, source Onshape IDs, category, vendor, and default stock `0`. Your team CSV or Google Sheet is then overlaid onto that catalog, matching rows by `id`, `partNumber`, `sku`, or `name`, so the sheet only needs to list parts your team owns. If a row includes a `Library Item` such as `Flanged Radial Bearing`, 6995Lib groups that row under the matching FRCDesignLib configured item and shows it in the option menu.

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

All users must open the same hosted 6995Lib server URL for stock counts to be shared. If one person runs a local server and another person runs a different local server, they will have different inventory state. For season use, deploy the same app to one persistent host such as Railway.

The settings dialog has a **Team Google Sheet** sync path. Paste the sheet URL and press Sync; the server discovers public tabs automatically, reads each tab as CSV, overlays counts onto the FRCDesignLib catalog, and stores the shared result in `data/state.json`. It accepts flexible tab headers such as `Count`, `Vendor`, `Link`, `Library Item`, `Option`, and descriptive columns like `Wheel Type`, `OD`, `BORE`, and `DUROMETER`.

Direct API sync example:

```bash
curl -s -X POST http://127.0.0.1:3000/api/team-sheet/sync \
  -H "Content-Type: application/json" \
  --data '{"url":"https://docs.google.com/spreadsheets/d/1mo9tM3eOdrzmg7zfGKR338vVqsFaYFnu5NnLvCsaI0M/edit?gid=1070467390#gid=1070467390"}'
```

Inventory sheet sync is read-only. Inserts decrement the shared server state immediately. The `Need To Order` list can be written back to a `Need To Order` tab in the same Google Sheet when Google Sheets API credentials are configured.

## CSV / Google Sheets Format

Start with [public/sample-inventory.csv](/Users/solstirling/Documents/6995Lib/public/sample-inventory.csv).

Best columns for inventory day:

```csv
category,libraryItem,option,stock,minimumStock,vendor,partNumber,sku,vendorUrl,onshapeConfiguration,notes
```

Use one row per real purchasable/configurable variant. Put the FRCDesignLib category in `category` and the base configured item name in `libraryItem`. Examples:

```csv
category,libraryItem,option,stock,vendor,partNumber,vendorUrl
Bearings & Bushings,Flanged Radial Bearing,"1/2 in Rounded Hex ID x 1.125 in OD x 0.313 in WD",18,West Coast Products,WCP-0784,https://wcproducts.com/...
Wheels,Flex Wheel,4 in OD x 2 in WD x 60A,12,AndyMark,am-5173,https://www.andymark.com/...
```

Good tab names are the FRCDesignLib categories: `Bearings & Bushings`, `Fasteners`, `Gears`, `Pulleys & Belt Accessories`, `Sprockets & Chain Accessories`, `Wheels`, `Gearboxes`, `Spacers & Standoffs`, `Shaft & Bearing Accessories`, `Motors & Servos`, `Control System`, `Pneumatics`, `Sensors`, `Structure`, `Extrusions & Shafts`, `Swerve`, `Linear Mechanism Components`, `Bumper Mounting`, and `KrayonCAD`.

For Google Sheets, use **Share -> General access -> Anyone with the link can view** or **File -> Share -> Publish to web**. Paste the normal sheet URL in the import dialog; 6995Lib discovers all tabs.

## Live Need To Order Google Sheet

6995Lib writes the order list to a `Need To Order` tab using a Google service account. Set these on Railway:

```bash
GOOGLE_SERVICE_ACCOUNT_EMAIL="6995lib-orders@YOUR_PROJECT.iam.gserviceaccount.com"
GOOGLE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
ORDER_SHEET_ID="1mo9tM3eOdrzmg7zfGKR338vVqsFaYFnu5NnLvCsaI0M"
ORDER_SHEET_TAB="Need To Order"
```

Then share the inventory Google Sheet with the service-account email as **Editor**. The app will create or update the `Need To Order` tab whenever the order list changes, and the dialog also has an **Update Google Sheet** button.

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

For configured parts, put the encoded Onshape configuration string in the `onshapeConfiguration` column when you know it. If that column is blank, the row still appears in the menus and tracks stock, but CAD derive/insert uses the source model's default configuration.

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
