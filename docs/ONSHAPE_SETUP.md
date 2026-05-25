# Onshape Setup Notes

## 1. Host 6995Lib

For testing:

```bash
npm run dev
```

Onshape must iframe an HTTPS URL, so expose the local server with a tunnel:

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

## 4. Fill Source Columns

Load the FRCDesignLib catalog first so 6995Lib has every official part, thumbnail, and source Onshape ID. The app accepts the same `LibraryOut` JSON shape returned by FRCDesignApp's `/api/library/frc-design-lib` endpoint:

```bash
curl -s -X POST http://127.0.0.1:3000/api/catalog/frcdesignlib \
  -H "Content-Type: application/json" \
  --data @frcdesignlib-library.json
```

After that, team inventory CSV rows can be short and only overlay counts:

```csv
id,name,partNumber,sku,stock,minimumStock,vendorUrl,notes
```

If you are adding custom parts outside the FRCDesignLib catalog, each inventory row should identify the source Onshape model:

```csv
onshapeDocumentId,onshapeVersionId,onshapeElementId,onshapePartId
```

Use a version or microversion for library parts so robot designs do not change unexpectedly when the source library changes.

## Shared Inventory

Team-wide counts are shared by the 6995Lib server. Everyone must use the same hosted app URL, and that one server stores `data/state.json`.

To sync the team Google Sheet, use the settings dialog or the API:

```bash
curl -s -X POST http://127.0.0.1:3000/api/team-sheet/sync \
  -H "Content-Type: application/json" \
  --data '{"url":"https://docs.google.com/spreadsheets/d/1mo9tM3eOdrzmg7zfGKR338vVqsFaYFnu5NnLvCsaI0M/edit?gid=1070467390#gid=1070467390","tabs":"Wheels=1070467390"}'
```

Add more sheet tabs as one line per tab:

```text
Wheels=1070467390
Belts=...
Motors=...
```

The app reads Google Sheets as CSV. Inserts update the shared server state immediately; they do not write back into Google Sheets unless a separate Apps Script or Sheets API writeback is added.

## 5. Assembly vs Part Studio

Assemblies are ready through `POST /api/v9/assemblies/d/{targetDid}/w/{targetWid}/e/{targetEid}/instances`.

Part Studios derive source Part Studios using an `importDerived` Feature API payload when the catalog row includes a source microversion. The app also accepts `onshapeFeatureJson` for custom Derived payloads when a row needs special behavior.
