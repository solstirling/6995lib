# Onshape Setup Notes

## 1. Host 6995Lib

For testing:

```bash
npm run dev
```

Onshape must iframe an HTTPS URL, so expose the local server with a tunnel or deploy it to a host such as Railway:

```bash
ngrok http 3000
```

Use the generated HTTPS URL as the extension base.

## 2. Create The Extension

In Onshape Developer settings:

1. Create an OAuth app or internal app.
2. Add an **Element right panel** extension.
3. Enable the **Part Studio** and **Assembly** contexts.
4. Use this action URL:

```text
Assembly:
https://YOUR_HOST/app?elementType=ASSEMBLY&documentId={$documentId}&instanceType={$workspaceOrVersion}&instanceId={$workspaceOrVersionId}&elementId={$elementId}&server=https://cad.onshape.com

Part Studio:
https://YOUR_HOST/app?elementType=PARTSTUDIO&documentId={$documentId}&instanceType={$workspaceOrVersion}&instanceId={$workspaceOrVersionId}&elementId={$elementId}&server=https://cad.onshape.com
```

## 3. Configure Authentication

For a team-internal tool, API keys are the fastest path:

```bash
export ONSHAPE_ACCESS_KEY="..."
export ONSHAPE_SECRET_KEY="..."
npm run dev
```

For a real published app, use OAuth instead and pass an access token to the server as `ONSHAPE_OAUTH_TOKEN` or replace the placeholder with a proper OAuth session store.

Exact API-key path in Onshape:

1. Open Onshape in a browser.
2. Click your user icon in the top right.
3. Go to **My account -> Developer portal -> API keys**.
4. Create a new key, copy the access key and secret once, and put them in Railway as `ONSHAPE_ACCESS_KEY` and `ONSHAPE_SECRET_KEY`.
5. Make sure the Onshape account that owns the key can edit the robot documents and can view the FRCDesignLib source documents.
6. Redeploy Railway after adding the variables.

## 4. Fill Source Columns

Load the FRCDesignLib catalog first so 6995Lib has every official part, thumbnail, and source Onshape ID. The app accepts the same `LibraryOut` JSON shape returned by FRCDesignApp's `/api/library/frc-design-lib` endpoint:

```bash
curl -s -X POST http://127.0.0.1:3000/api/catalog/frcdesignlib \
  -H "Content-Type: application/json" \
  --data @frcdesignlib-library.json
```

After that, team inventory CSV rows can be short and only overlay counts:

```csv
category,libraryItem,option,stock,minimumStock,vendor,partNumber,sku,vendorUrl,onshapeConfiguration,notes
```

Use one row per real variant. `libraryItem` should match the configured FRCDesignLib item card, such as `Flanged Radial Bearing`, `Flex Wheel`, `Sprocket`, or `Bolt`. `option` is the menu label shown to designers. `onshapeConfiguration` is optional but recommended for configured CAD inserts; without it, the row still tracks stock and orders but uses the source model's default CAD configuration.

If you are adding custom parts outside the FRCDesignLib catalog, each inventory row should identify the source Onshape model:

```csv
onshapeDocumentId,onshapeVersionId,onshapeElementId,onshapePartId
```

Use a version or microversion for library parts so robot designs do not change unexpectedly when the source library changes.

## Shared Inventory

Team-wide counts are shared by the 6995Lib server. Everyone must use the same hosted app URL, and that one server stores `data/state.json`.

To sync the team Google Sheet, use the settings dialog or the API. Paste the sheet URL only; the server discovers public tabs automatically:

```bash
curl -s -X POST http://127.0.0.1:3000/api/team-sheet/sync \
  -H "Content-Type: application/json" \
  --data '{"url":"https://docs.google.com/spreadsheets/d/1mo9tM3eOdrzmg7zfGKR338vVqsFaYFnu5NnLvCsaI0M/edit?gid=1070467390#gid=1070467390"}'
```

The app reads inventory tabs from Google Sheets as CSV. Inserts update the shared server state immediately.

## Live Need To Order Sheet

To let 6995Lib update the order list tab directly:

1. Go to [Google Cloud Console](https://console.cloud.google.com/).
2. Create or select a project for 6995Lib.
3. Enable **Google Sheets API**.
4. Go to **IAM & Admin -> Service Accounts**.
5. Create a service account named `6995lib-orders`.
6. Open that service account, create a JSON key, and copy the `client_email` and `private_key`.
7. In Railway, set:

```bash
GOOGLE_SERVICE_ACCOUNT_EMAIL="client_email from the JSON key"
GOOGLE_PRIVATE_KEY="private_key from the JSON key, keeping the \n line breaks"
ORDER_SHEET_ID="the spreadsheet ID from the team sheet URL"
ORDER_SHEET_TAB="Need To Order"
```

8. Open the team inventory Google Sheet, click **Share**, and add the service-account email as **Editor**.
9. Redeploy Railway.
10. In 6995Lib, open **Need To Order** and click **Update Google Sheet**. The app will create/update the `Need To Order` tab.

## 5. Assembly vs Part Studio

Assemblies are ready through `POST /api/v9/assemblies/d/{targetDid}/w/{targetWid}/e/{targetEid}/instances`.

Part Studios derive source Part Studios using an `importDerived` Feature API payload when the catalog row includes a source microversion. The app passes `onshapeConfiguration` into the derived reference when a row provides one. It also accepts `onshapeFeatureJson` for custom Derived payloads when a row needs special behavior.
