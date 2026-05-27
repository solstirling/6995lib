const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const { URL } = require("node:url");

const PORT = Number(process.env.PORT || 3000);
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, "public");
const DIST_DIR = path.join(ROOT, "frontend", "dist");
const STATE_FILE = path.join(ROOT, "data", "state.json");
const STATE_TMP_FILE = path.join(ROOT, "data", "state.json.tmp");
const CATALOG_FILE = path.join(ROOT, "data", "frcdesignlib-catalog.json");
const MAX_BODY_BYTES = 10 * 1024 * 1024;

const DEFAULT_STATE = {
  inventory: [],
  orders: [],
  usageLog: [],
  settings: {
    libraryName: "6995Lib",
    sourceName: "",
    sheetUrl: "",
    teamSheetUrl: "",
    teamSheetTabs: [],
    teamSheetUpdatedAt: null,
    orderSheetTab: "Need To Order",
    orderSheetUpdatedAt: null,
    updatedAt: null
  }
};

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp"
};

function cloneDefaultState() {
  return JSON.parse(JSON.stringify(DEFAULT_STATE));
}

async function readState() {
  try {
    const text = await fs.readFile(STATE_FILE, "utf8");
    const parsed = JSON.parse(text);
    return {
      ...cloneDefaultState(),
      ...parsed,
      settings: { ...DEFAULT_STATE.settings, ...(parsed.settings || {}) },
      inventory: Array.isArray(parsed.inventory) ? parsed.inventory : [],
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
      usageLog: Array.isArray(parsed.usageLog) ? parsed.usageLog : []
    };
  } catch (error) {
    if (error.code === "ENOENT") return cloneDefaultState();
    throw error;
  }
}

async function writeState(state) {
  await fs.mkdir(path.dirname(STATE_FILE), { recursive: true });
  await fs.writeFile(STATE_TMP_FILE, JSON.stringify(state, null, 2));
  await fs.rename(STATE_TMP_FILE, STATE_FILE);
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, headers);
  res.end(body);
}

function sendJson(res, status, body) {
  send(res, status, JSON.stringify(body), {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
}

function sendError(res, status, message, details = undefined) {
  sendJson(res, status, { ok: false, error: message, details });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let received = 0;
    const chunks = [];

    req.on("data", (chunk) => {
      received += chunk.length;
      if (received > MAX_BODY_BYTES) {
        reject(Object.assign(new Error("Request body is too large."), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw.trim()) {
        resolve({});
        return;
      }

      try {
        resolve(JSON.parse(raw));
      } catch (error) {
        reject(Object.assign(new Error("Expected JSON request body."), { statusCode: 400 }));
      }
    });

    req.on("error", reject);
  });
}

function toNumber(value, fallback = 0) {
  if (value === "" || value === null || value === undefined) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function toBoolean(value) {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value !== "string") return false;
  return ["1", "true", "yes", "y"].includes(value.trim().toLowerCase());
}

function slugify(value) {
  return String(value || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function cleanString(value) {
  return typeof value === "string" ? value.trim() : "";
}

function splitList(value) {
  if (Array.isArray(value)) return value.map(cleanString).filter(Boolean);
  return cleanString(value)
    .split(/[;,]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function cleanUrl(value) {
  const text = cleanString(value);
  return /^(https?:\/\/|mailto:)/i.test(text) ? text : "";
}

function isVendorHomeUrl(url) {
  const cleaned = cleanUrl(url);
  if (!cleaned) return false;
  try {
    const parsed = new URL(cleaned);
    const pathName = parsed.pathname.replace(/\/+$/, "");
    return pathName === "" || pathName === "/";
  } catch {
    return false;
  }
}

function purchaseQuery(part) {
  return cleanString(part.partNumber || part.sku || part.name);
}

function vendorSearchUrl(vendor, part = {}) {
  const query = purchaseQuery(part);
  if (!query) return "";
  const encoded = encodeURIComponent(query);
  const normalizedVendor = cleanString(vendor).toLowerCase();

  if (normalizedVendor.includes("andymark")) return `https://www.andymark.com/search?q=${encoded}`;
  if (normalizedVendor.includes("last anvil")) return `https://www.lastanvil.com/search?q=${encoded}`;
  if (normalizedVendor.includes("mcmaster")) return part.partNumber ? `https://www.mcmaster.com/${encodeURIComponent(part.partNumber)}` : `https://www.mcmaster.com/${encoded}`;
  if (normalizedVendor.includes("redux")) return `https://www.reduxrobotics.com/search?q=${encoded}`;
  if (normalizedVendor.includes("rev")) return `https://www.revrobotics.com/search?q=${encoded}`;
  if (normalizedVendor.includes("swerve")) return `https://www.swervedrivespecialties.com/search?q=${encoded}`;
  if (normalizedVendor.includes("swyft")) return `https://www.swyftrobotics.com/search?q=${encoded}`;
  if (normalizedVendor.includes("thrifty")) return `https://www.thethriftybot.com/search?q=${encoded}`;
  if (normalizedVendor.includes("vex")) return `https://www.vexrobotics.com/catalogsearch/result/?q=${encoded}`;
  if (normalizedVendor.includes("west coast")) return `https://wcproducts.com/search?q=${encoded}`;

  return "";
}

function bestPurchaseUrl(part) {
  const directUrl = cleanUrl(part.vendorUrl || part.purchaseUrl);
  if (directUrl && !isVendorHomeUrl(directUrl)) return directUrl;
  return vendorSearchUrl(part.vendor, part) || directUrl;
}

function normalizePart(input, index = 0) {
  const name = cleanString(input.name || input.title || input.part || input.item);
  const partNumber = cleanString(input.partNumber || input.part_number || input.partNo);
  const sku = cleanString(input.sku || input.vendorSku || input.vendor_sku);
  const id = cleanString(input.id) || slugify(partNumber || sku || name || `part-${index + 1}`);

  const thumbnailUrls = input.thumbnailUrls && typeof input.thumbnailUrls === "object" ? input.thumbnailUrls : {};

  return {
    id,
    name: name || partNumber || sku || `Part ${index + 1}`,
    category: cleanString(input.category) || "Uncategorized",
    subcategory: cleanString(input.subcategory),
    sku,
    partNumber,
    description: cleanString(input.description),
    stock: Math.max(0, Math.floor(toNumber(input.stock ?? input.quantity ?? input.qty ?? input.onHand, 0))),
    unit: cleanString(input.unit) || "ea",
    minimumStock: Math.max(0, Math.floor(toNumber(input.minimumStock ?? input.minStock ?? input.reorderPoint, 0))),
    vendor: cleanString(input.vendor),
    vendorUrl: cleanUrl(input.purchaseUrl || input.vendorUrl || input.vendorURL || input.vendor_link || input.link),
    categoryThumbnailUrl: cleanString(input.categoryThumbnailUrl || input.documentThumbnailUrl),
    thumbnailUrl: cleanString(
      input.thumbnailUrl ||
        input.thumbnail ||
        input.image ||
        input.imageUrl ||
        thumbnailUrls["300x300"] ||
        thumbnailUrls["70x40"] ||
        thumbnailUrls.STANDARD ||
        thumbnailUrls.TINY
    ),
    thumbnailUrls,
    tags: splitList(input.tags),
    notes: cleanString(input.notes),
    onshapeDocumentId: cleanString(input.onshapeDocumentId),
    onshapeVersionId: cleanString(input.onshapeVersionId),
    onshapeMicroversionId: cleanString(input.onshapeMicroversionId),
    onshapeWorkspaceId: cleanString(input.onshapeWorkspaceId),
    onshapeInstanceType: canonicalInstanceType(input.onshapeInstanceType || input.instanceType),
    onshapeElementId: cleanString(input.onshapeElementId),
    onshapePartId: cleanString(input.onshapePartId),
    onshapeConfiguration: cleanString(input.onshapeConfiguration),
    onshapeIsAssembly: toBoolean(input.onshapeIsAssembly),
    onshapeWholePartStudio: toBoolean(input.onshapeWholePartStudio),
    onshapeFeatureJson: input.onshapeFeatureJson || "",
    sourceLibrary: cleanString(input.sourceLibrary),
    sourceDocumentName: cleanString(input.sourceDocumentName)
  };
}

function normalizedKey(value) {
  return slugify(value).replace(/-/g, "");
}

function partMatchKeys(part) {
  return [
    part.id,
    part.partNumber,
    part.sku,
    part.name,
    `${part.vendor}:${part.name}`,
    `${part.category}:${part.name}`
  ]
    .map(normalizedKey)
    .filter(Boolean);
}

function isStockExempt(part) {
  const text = [part.category, part.sourceDocumentName, part.name, part.tags?.join(" ")]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return text.includes("krayoncad") || text.includes("krayon cad");
}

function buildPartIndex(parts) {
  const index = new Map();
  parts.forEach((part, position) => {
    for (const key of partMatchKeys(part)) {
      if (!index.has(key)) index.set(key, position);
    }
  });
  return index;
}

function overlayInventory(baseParts, overlayRows) {
  const merged = baseParts.map((part) => ({ ...part }));
  const index = buildPartIndex(merged);

  overlayRows.map(normalizePart).forEach((overlayPart) => {
    const matchedPosition = partMatchKeys(overlayPart)
      .map((key) => index.get(key))
      .find((position) => position !== undefined);

    if (matchedPosition === undefined) {
      merged.push(overlayPart);
      const newPosition = merged.length - 1;
      for (const key of partMatchKeys(overlayPart)) {
        if (!index.has(key)) index.set(key, newPosition);
      }
      return;
    }

    const current = merged[matchedPosition];
    merged[matchedPosition] = {
      ...current,
      stock: overlayPart.stock,
      minimumStock: overlayPart.minimumStock,
      unit: overlayPart.unit || current.unit,
      sku: overlayPart.sku || current.sku,
      partNumber: overlayPart.partNumber || current.partNumber,
      vendor: overlayPart.vendor || current.vendor,
      vendorUrl: overlayPart.vendorUrl || current.vendorUrl,
      categoryThumbnailUrl: overlayPart.categoryThumbnailUrl || current.categoryThumbnailUrl,
      thumbnailUrl: overlayPart.thumbnailUrl || current.thumbnailUrl,
      notes: overlayPart.notes || current.notes,
      sourceLibrary: current.sourceLibrary || overlayPart.sourceLibrary,
      sourceDocumentName: current.sourceDocumentName || overlayPart.sourceDocumentName,
      tags: overlayPart.tags?.length ? [...new Set([...(current.tags || []), ...overlayPart.tags])] : current.tags
    };
  });

  return merged;
}

const INVENTORY_FIELD_ALIASES = {
  id: ["id", "libraryid", "inventoryid"],
  name: ["name", "part", "title", "item", "partname", "wheeltype", "belttype", "pulleytype", "geartype", "motor", "product"],
  category: ["category", "type", "group"],
  subcategory: ["subcategory", "subtype", "subgroup"],
  sku: ["sku", "vendorsku", "vendorpart", "vendorpartnumber", "productid", "partid"],
  partNumber: ["partnumber", "partno", "teamnumber", "number", "model", "productnumber"],
  description: ["description", "desc"],
  configurationGroup: ["configurationgroup", "libraryitem", "frcdesignlibitem", "baseitem", "basepart", "configuredpart", "partfamily", "itemtype"],
  variantName: ["variant", "option", "dimensions", "size", "configurationoption", "configoption"],
  stock: ["stock", "qty", "quantity", "onhand", "count", "inventory"],
  unit: ["unit", "units"],
  minimumStock: ["minimumstock", "minstock", "reorderpoint", "minimum", "min"],
  vendor: ["vendor", "supplier", "source"],
  vendorUrl: ["vendorurl", "vendorlink", "purchaseurl", "url", "link", "orderlink"],
  notes: ["notes", "info", "comments"],
  thumbnailUrl: ["thumbnailurl", "thumbnail", "image", "imageurl", "photourl"],
  tags: ["tags", "keywords"],
  onshapeDocumentId: ["onshapedocumentid", "documentid", "sourcedocumentid", "did"],
  onshapeVersionId: ["onshapeversionid", "versionid", "sourceversionid", "vid"],
  onshapeMicroversionId: ["onshapemicroversionid", "microversionid", "mid"],
  onshapeWorkspaceId: ["onshapeworkspaceid", "sourceworkspaceid", "wid"],
  onshapeInstanceType: ["onshapeinstancetype", "instancetype", "wvm"],
  onshapeElementId: ["onshapeelementid", "elementid", "sourceelementid", "eid"],
  onshapePartId: ["onshapepartid", "partid", "pid"],
  onshapeConfiguration: ["onshapeconfiguration", "configuration", "config"],
  onshapeIsAssembly: ["onshapeisassembly", "isassembly"],
  onshapeWholePartStudio: ["onshapewholepartstudio", "wholepartstudio", "iswholepartstudio"],
  onshapeFeatureJson: ["onshapefeaturejson", "featurejson", "partstudiofeaturejson"]
};

const GENERIC_NAME_SKIP_HEADERS = new Set([
  "id",
  "sku",
  "vendorsku",
  "vendorpart",
  "vendorpartnumber",
  "partnumber",
  "partno",
  "stock",
  "qty",
  "quantity",
  "onhand",
  "count",
  "inventory",
  "minimumstock",
  "minstock",
  "reorderpoint",
  "vendor",
  "supplier",
  "source",
  "vendorurl",
  "vendorlink",
  "purchaseurl",
  "url",
  "link",
  "orderlink",
  "notes",
  "info",
  "comments",
  "category",
  "group",
  "configurationgroup",
  "libraryitem",
  "frcdesignlibitem",
  "baseitem",
  "basepart",
  "configuredpart",
  "partfamily",
  "itemtype",
  "variant",
  "option",
  "dimensions",
  "size",
  "tags",
  "keywords"
]);

function normalizeHeader(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let inQuotes = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];
    if (char === '"' && inQuotes && next === '"') {
      cell += '"';
      index += 1;
      continue;
    }
    if (char === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (char === "," && !inQuotes) {
      row.push(cell);
      cell = "";
      continue;
    }
    if ((char === "\n" || char === "\r") && !inQuotes) {
      if (char === "\r" && next === "\n") index += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      continue;
    }
    cell += char;
  }

  row.push(cell);
  rows.push(row);
  return rows;
}

function getAliasedField(row, field) {
  for (const alias of INVENTORY_FIELD_ALIASES[field] || [field]) {
    if (row[alias] !== undefined && cleanString(row[alias]) !== "") return cleanString(row[alias]);
  }
  return "";
}

function getExplicitCategoryField(row) {
  for (const header of ["category", "group"]) {
    if (row[header] !== undefined && cleanString(row[header]) !== "") return cleanString(row[header]);
  }
  return "";
}

function getDirectNameField(row) {
  for (const header of ["name", "part", "title", "item", "partname", "product"]) {
    if (row[header] !== undefined && cleanString(row[header]) !== "") return cleanString(row[header]);
  }
  return "";
}

function inferInventoryName(row, index) {
  const explicitName = getDirectNameField(row);
  if (explicitName) return explicitName;

  const configurationGroup = getAliasedField(row, "configurationGroup");
  const variantName = getAliasedField(row, "variantName");
  if (configurationGroup && variantName) return `${configurationGroup} - ${variantName}`;
  if (variantName) return variantName;

  const descriptiveCells = Object.entries(row)
    .filter(([header, value]) => cleanString(value) && !GENERIC_NAME_SKIP_HEADERS.has(header))
    .map(([, value]) => cleanString(value))
    .slice(0, 5);

  return descriptiveCells.join(" - ") || getAliasedField(row, "partNumber") || getAliasedField(row, "sku") || `Inventory item ${index + 1}`;
}

function csvToInventory(csvText, options = {}) {
  const rows = parseCsv(csvText);
  if (rows.length < 2) return [];

  const headers = rows[0].map(normalizeHeader);
  return rows
    .slice(1)
    .filter((row) => row.some((cell) => cleanString(cell)))
    .map((row, index) => {
      const record = {};
      headers.forEach((header, columnIndex) => {
        record[header] = row[columnIndex] || "";
      });

      const name = inferInventoryName(record, index);
      const category = getExplicitCategoryField(record) || options.category || getAliasedField(record, "category") || "Team Inventory";
      const link = getAliasedField(record, "vendorUrl");
      const configurationGroup = getAliasedField(record, "configurationGroup");
      const variantName = getAliasedField(record, "variantName");
      const notes = [getAliasedField(record, "notes"), link && !cleanUrl(link) ? `Link: ${link}` : ""]
        .filter(Boolean)
        .join(" | ");

      return normalizePart(
        {
          id: getAliasedField(record, "id") || slugify(`${category}-${getAliasedField(record, "partNumber") || getAliasedField(record, "sku") || name}`),
          name,
          category,
          subcategory: getAliasedField(record, "subcategory"),
          sku: getAliasedField(record, "sku"),
          partNumber: getAliasedField(record, "partNumber"),
          description: getAliasedField(record, "description"),
          stock: getAliasedField(record, "stock"),
          unit: getAliasedField(record, "unit") || "ea",
          minimumStock: getAliasedField(record, "minimumStock"),
          vendor: getAliasedField(record, "vendor"),
          vendorUrl: link,
          notes,
          thumbnailUrl: getAliasedField(record, "thumbnailUrl"),
          tags: [options.category, configurationGroup, getAliasedField(record, "tags")].filter(Boolean).join(";"),
          onshapeDocumentId: getAliasedField(record, "onshapeDocumentId"),
          onshapeVersionId: getAliasedField(record, "onshapeVersionId"),
          onshapeMicroversionId: getAliasedField(record, "onshapeMicroversionId"),
          onshapeWorkspaceId: getAliasedField(record, "onshapeWorkspaceId"),
          onshapeInstanceType: getAliasedField(record, "onshapeInstanceType"),
          onshapeElementId: getAliasedField(record, "onshapeElementId"),
          onshapePartId: getAliasedField(record, "onshapePartId"),
          onshapeConfiguration: getAliasedField(record, "onshapeConfiguration") || variantName,
          onshapeIsAssembly: getAliasedField(record, "onshapeIsAssembly"),
          onshapeWholePartStudio: getAliasedField(record, "onshapeWholePartStudio"),
          onshapeFeatureJson: getAliasedField(record, "onshapeFeatureJson"),
          sourceLibrary: options.sourceLibrary || "Team Sheet",
          sourceDocumentName: options.category || ""
        },
        index
      );
    })
    .filter((part) => part.name);
}

function googleSheetIdFromUrl(url) {
  const match = cleanString(url).match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return match ? match[1] : "";
}

function gidFromUrl(url) {
  const text = cleanString(url);
  const hashMatch = text.match(/[?#&]gid=([0-9]+)/);
  return hashMatch ? hashMatch[1] : "";
}

function googleCsvUrl(sheetUrl, gid) {
  const sheetId = googleSheetIdFromUrl(sheetUrl);
  if (!sheetId) return sheetUrl;
  const csvGid = cleanString(gid) || gidFromUrl(sheetUrl) || "0";
  return `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv&gid=${encodeURIComponent(csvGid)}`;
}

function parseTeamSheetTabs(input, sheetUrl) {
  if (Array.isArray(input)) {
    return input
      .map((entry) => {
        if (typeof entry === "string") return parseTeamSheetTabLine(entry);
        return {
          name: cleanString(entry.name || entry.category || entry.title),
          gid: cleanString(entry.gid || entry.sheetId || entry.id),
          url: cleanString(entry.url)
        };
      })
      .filter((entry) => entry.gid || entry.url);
  }

  const text = cleanString(input);
  if (text) {
    return text
      .split(/\r?\n/)
      .map(parseTeamSheetTabLine)
      .filter((entry) => entry.gid || entry.url);
  }

  const gid = gidFromUrl(sheetUrl);
  return gid ? [{ name: "", gid, url: "" }] : [];
}

function parseTeamSheetTabLine(line) {
  const text = cleanString(line);
  if (!text) return { name: "", gid: "", url: "" };
  if (/^https?:\/\//i.test(text)) {
    return { name: "", gid: gidFromUrl(text), url: text };
  }

  const [left, right] = text.split(/[=,|:]/).map(cleanString);
  if (/^\d+$/.test(left) && !right) return { name: "", gid: left, url: "" };
  if (/^\d+$/.test(left)) return { name: right, gid: left, url: "" };
  return { name: left, gid: right, url: "" };
}

function decodeHtml(value) {
  return cleanString(value)
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function decodeJsString(value) {
  return decodeHtml(value)
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\"/g, '"')
    .replace(/\\\//g, "/")
    .replace(/\\\\/g, "\\");
}

function addDiscoveredTab(tabs, name, gid) {
  const cleanName = decodeJsString(name).replace(/<[^>]*>/g, "").trim();
  const cleanGid = cleanString(gid);
  if (!cleanGid || !/^\d+$/.test(cleanGid)) return;
  if (!cleanName || /^gid$/i.test(cleanName)) return;
  if (tabs.some((tab) => tab.gid === cleanGid)) return;
  tabs.push({ name: cleanName, gid: cleanGid, url: "" });
}

function extractGoogleSheetTabs(html) {
  const text = decodeJsString(html).replace(/\\u003d/g, "=").replace(/\\u0026/g, "&");
  const tabs = [];
  const patterns = [
    { regex: /<a[^>]+gid=(\d+)[^>]*>([^<]+)<\/a>/gi, gidIndex: 1, nameIndex: 2 },
    { regex: /\{"gid":(\d+),"name":"((?:\\.|[^"])*)"/g, gidIndex: 1, nameIndex: 2 },
    { regex: /\{"name":"((?:\\.|[^"])*)","gid":(\d+)/g, gidIndex: 2, nameIndex: 1 },
    { regex: /"sheetId":(\d+),"title":"((?:\\.|[^"])*)"/g, gidIndex: 1, nameIndex: 2 },
    { regex: /"title":"((?:\\.|[^"])*)","index":\d+,"sheetId":(\d+)/g, gidIndex: 2, nameIndex: 1 },
    { regex: /\[21350203,"\[\d+,0,"(\d+)",\[\{"1":\[\[0,0,"([^"]+)"/g, gidIndex: 1, nameIndex: 2 }
  ];

  for (const pattern of patterns) {
    let match;
    while ((match = pattern.regex.exec(text))) {
      addDiscoveredTab(tabs, match[pattern.nameIndex], match[pattern.gidIndex]);
    }
  }

  return tabs;
}

async function fetchTextIfOk(url, headers = {}) {
  const response = await fetch(url, { headers });
  if (!response.ok) return "";
  return response.text();
}

async function discoverGoogleSheetTabs(sheetUrl) {
  const sheetId = googleSheetIdFromUrl(sheetUrl);
  if (!sheetId) return [];

  const baseUrl = `https://docs.google.com/spreadsheets/d/${sheetId}`;
  const urls = [
    cleanString(sheetUrl),
    `${baseUrl}/edit`,
    `${baseUrl}/pubhtml`,
    `${baseUrl}/htmlview`
  ].filter(Boolean);

  for (const url of [...new Set(urls)]) {
    try {
      const html = await fetchTextIfOk(url, { Accept: "text/html,*/*" });
      const tabs = extractGoogleSheetTabs(html);
      if (tabs.length) return tabs;
    } catch {
      // Try the next discovery URL before falling back to the gid in the pasted link.
    }
  }

  return [];
}

async function resolveTeamSheetTabs(input, sheetUrl) {
  const hasExplicitTabs = Array.isArray(input) ? input.length > 0 : Boolean(cleanString(input));
  if (hasExplicitTabs) {
    const explicitTabs = parseTeamSheetTabs(input, sheetUrl);
    if (explicitTabs.length) return explicitTabs;
  }

  if (!googleSheetIdFromUrl(sheetUrl)) {
    return [{ name: "CSV", gid: "", url: sheetUrl }];
  }

  const discoveredTabs = await discoverGoogleSheetTabs(sheetUrl);
  if (discoveredTabs.length) return discoveredTabs;

  const gid = gidFromUrl(sheetUrl);
  return [{ name: "Team Inventory", gid: gid || "0", url: "" }];
}

async function fetchCsvText(url) {
  const response = await fetch(url, { headers: { Accept: "text/csv,text/plain,*/*" } });
  if (!response.ok) {
    throw Object.assign(new Error(`Could not fetch CSV. Remote server returned ${response.status}.`), {
      statusCode: 502
    });
  }
  return response.text();
}

let googleTokenCache = null;

function googlePrivateKey() {
  return cleanString(process.env.GOOGLE_PRIVATE_KEY).replace(/\\n/g, "\n");
}

function hasGoogleSheetsAuth() {
  return Boolean(process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL && googlePrivateKey());
}

function orderSheetId(state) {
  return (
    cleanString(process.env.ORDER_SHEET_ID) ||
    googleSheetIdFromUrl(process.env.ORDER_SHEET_URL) ||
    googleSheetIdFromUrl(state.settings?.teamSheetUrl) ||
    googleSheetIdFromUrl(state.settings?.sheetUrl)
  );
}

function orderSheetTab(state) {
  return cleanString(process.env.ORDER_SHEET_TAB || state.settings?.orderSheetTab) || "Need To Order";
}

function googleSheetRange(tabName, range) {
  return `'${String(tabName).replace(/'/g, "''")}'!${range}`;
}

function encodePathSegment(value) {
  return encodeURIComponent(value).replace(/%2F/g, "/");
}

function base64UrlJson(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

async function googleSheetsAccessToken() {
  if (!hasGoogleSheetsAuth()) {
    throw Object.assign(new Error("Google Sheets service account credentials are not configured."), { statusCode: 400 });
  }

  if (googleTokenCache && googleTokenCache.expiresAt > Date.now() + 60_000) {
    return googleTokenCache.token;
  }

  const now = Math.floor(Date.now() / 1000);
  const unsigned = [
    base64UrlJson({ alg: "RS256", typ: "JWT" }),
    base64UrlJson({
      iss: cleanString(process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL),
      scope: "https://www.googleapis.com/auth/spreadsheets",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600
    })
  ].join(".");
  const signature = crypto.createSign("RSA-SHA256").update(unsigned).sign(googlePrivateKey()).toString("base64url");
  const assertion = `${unsigned}.${signature}`;
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion
    }).toString()
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) {
    throw Object.assign(new Error("Google Sheets authorization failed."), { statusCode: response.status || 502, details: data });
  }

  googleTokenCache = {
    token: data.access_token,
    expiresAt: Date.now() + Math.max(60, Number(data.expires_in || 3600) - 30) * 1000
  };
  return googleTokenCache.token;
}

async function googleSheetsRequest(sheetId, method, apiPath, body = undefined) {
  const token = await googleSheetsAccessToken();
  const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}${apiPath}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      "Content-Type": "application/json"
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw Object.assign(new Error(`Google Sheets API returned ${response.status}.`), {
      statusCode: response.status,
      details: data
    });
  }
  return data;
}

async function ensureGoogleSheetTab(sheetId, tabName) {
  const metadata = await googleSheetsRequest(sheetId, "GET", "?fields=sheets.properties.title", undefined);
  const titles = (metadata.sheets || []).map((sheet) => sheet.properties?.title).filter(Boolean);
  if (titles.includes(tabName)) return;

  await googleSheetsRequest(sheetId, "POST", ":batchUpdate", {
    requests: [{ addSheet: { properties: { title: tabName } } }]
  });
}

function sheetFormulaString(value) {
  return String(value || "").replace(/"/g, '""');
}

function orderRowsForSheet(state) {
  const headers = ["Name", "Needed", "Vendor", "Purchase Link", "Part Number", "SKU", "Category", "Reason", "Last Used", "Part ID"];
  const rows = [...state.orders]
    .sort((a, b) => `${a.category} ${a.name}`.localeCompare(`${b.category} ${b.name}`, undefined, { numeric: true, sensitivity: "base" }))
    .map((order) => [
      order.name,
      Number(order.needed || 0),
      order.vendor,
      order.vendorUrl ? `=HYPERLINK("${sheetFormulaString(order.vendorUrl)}","Open")` : "",
      order.partNumber,
      order.sku,
      order.category,
      order.reason,
      order.lastUsedAt,
      order.partId
    ]);
  return [headers, ...rows];
}

async function syncOrdersToGoogleSheet(state) {
  const sheetId = orderSheetId(state);
  const tabName = orderSheetTab(state);

  if (!sheetId) {
    return { ok: false, skipped: true, reason: "No order sheet is configured." };
  }

  if (!hasGoogleSheetsAuth()) {
    return { ok: false, skipped: true, reason: "Google Sheets service account credentials are not configured." };
  }

  await ensureGoogleSheetTab(sheetId, tabName);
  const range = googleSheetRange(tabName, "A:J");
  await googleSheetsRequest(sheetId, "POST", `/values/${encodePathSegment(range)}:clear`, {});
  await googleSheetsRequest(
    sheetId,
    "PUT",
    `/values/${encodePathSegment(googleSheetRange(tabName, "A1"))}?valueInputOption=USER_ENTERED`,
    {
      range: googleSheetRange(tabName, "A1"),
      majorDimension: "ROWS",
      values: orderRowsForSheet(state)
    }
  );

  state.settings = {
    ...state.settings,
    orderSheetTab: tabName,
    orderSheetUpdatedAt: new Date().toISOString()
  };

  return { ok: true, sheetId, tabName, count: state.orders.length, updatedAt: state.settings.orderSheetUpdatedAt };
}

async function writeStateAndSyncOrders(state) {
  let orderSheet = { ok: false, skipped: true, reason: "Google Sheet sync not requested." };
  try {
    orderSheet = await syncOrdersToGoogleSheet(state);
  } catch (error) {
    console.error("Order sheet sync failed:", error);
    orderSheet = { ok: false, error: error.message || "Order sheet sync failed.", details: error.details };
  }
  await writeState(state);
  return orderSheet;
}

const VENDOR_HOME_URLS = {
  AM: "https://www.andymark.com/",
  AndyMark: "https://www.andymark.com/",
  LAI: "https://www.lastanvil.com/",
  MCM: "https://www.mcmaster.com/",
  "McMaster-Carr": "https://www.mcmaster.com/",
  Redux: "https://www.reduxrobotics.com/",
  "Redux Robotics": "https://www.reduxrobotics.com/",
  REV: "https://www.revrobotics.com/",
  "REV Robotics": "https://www.revrobotics.com/",
  SDS: "https://www.swervedrivespecialties.com/",
  "Swerve Drive Specialties": "https://www.swervedrivespecialties.com/",
  SWYFT: "https://www.swyftrobotics.com/",
  TTB: "https://www.thethriftybot.com/",
  "The Thrifty Bot": "https://www.thethriftybot.com/",
  VEX: "https://www.vexrobotics.com/",
  VEXpro: "https://www.vexrobotics.com/",
  WCP: "https://wcproducts.com/",
  "West Coast Products": "https://wcproducts.com/"
};

const VENDOR_NAMES = {
  AM: "AndyMark",
  LAI: "Last Anvil Innovations",
  MCM: "McMaster-Carr",
  Redux: "Redux Robotics",
  REV: "REV Robotics",
  SDS: "Swerve Drive Specialties",
  SWYFT: "SWYFT",
  TTB: "The Thrifty Bot",
  VEX: "VEXpro",
  WCP: "West Coast Products"
};

function vendorName(vendors = []) {
  const vendor = Array.isArray(vendors) ? vendors[0] : vendors;
  return VENDOR_NAMES[vendor] || vendor || "";
}

function vendorUrl(vendor) {
  return VENDOR_HOME_URLS[vendor] || "";
}

function firstThumbnail(thumbnailUrls = {}) {
  return (
    cleanString(thumbnailUrls["300x300"]) ||
    cleanString(thumbnailUrls["70x40"]) ||
    cleanString(thumbnailUrls.STANDARD) ||
    cleanString(thumbnailUrls.TINY)
  );
}

function canonicalInstanceType(instanceType) {
  const value =
    typeof instanceType === "string"
      ? instanceType.toLowerCase()
      : instanceType && typeof instanceType === "object" && instanceType.value
        ? String(instanceType.value).toLowerCase()
        : "";

  if (value === "v" || value === "version") return "v";
  if (value === "w" || value === "workspace") return "w";
  if (value === "m" || value === "microversion") return "m";
  return "";
}

function transformFrcDesignLibrary(libraryPayload) {
  const library = libraryPayload?.state?.library || libraryPayload?.library || libraryPayload;
  const documents = library?.documents || {};
  const elements = library?.elements || {};
  const documentOrder = Array.isArray(library?.documentOrder) ? library.documentOrder : Object.keys(documents);
  const parts = [];

  for (const documentId of documentOrder) {
    const documentObj = documents[documentId];
    if (!documentObj) continue;

    const elementOrder = Array.isArray(documentObj.elementOrder)
      ? documentObj.elementOrder
      : Object.values(elements)
          .filter((element) => element?.documentId === documentId)
          .map((element) => element.id);

    for (const elementId of elementOrder) {
      const element = elements[elementId];
      if (!element) continue;
      if (element.isVisible === false && /^go to\b/i.test(cleanString(element.name))) continue;

      const pathObj = element.path || {};
      const instanceType = canonicalInstanceType(pathObj.instanceType);
      const vendor = vendorName(element.vendors);
      const thumbnailUrls = element.thumbnailUrls || {};
      const documentThumbnailUrl = firstThumbnail(documentObj.thumbnailUrls || {});

      parts.push(
        normalizePart(
          {
            id: element.id,
            name: element.name,
            category: documentObj.name || "FRCDesignLib",
            subcategory: element.elementType === "ASSEMBLY" ? "Assembly" : "Part Studio",
            stock: 0,
            minimumStock: 0,
            vendor,
            vendorUrl: vendorSearchUrl(vendor, { name: element.name }),
            categoryThumbnailUrl: documentThumbnailUrl,
            thumbnailUrl: firstThumbnail(thumbnailUrls),
            thumbnailUrls,
            tags: [
              element.elementType,
              element.configurationId ? "configured" : "",
              element.isVisible === false ? "hidden" : "",
              ...(Array.isArray(element.vendors) ? element.vendors : [])
            ].filter(Boolean),
            onshapeDocumentId: pathObj.documentId || element.documentId,
            onshapeVersionId: instanceType === "v" ? pathObj.instanceId : "",
            onshapeWorkspaceId: instanceType === "w" ? pathObj.instanceId : "",
            onshapeInstanceType: instanceType,
            onshapeElementId: pathObj.elementId || element.id,
            onshapeMicroversionId: instanceType === "m" ? pathObj.instanceId : element.microversionId,
            onshapeConfiguration: cleanString(element.configuration || element.configurationString),
            onshapeIsAssembly: element.elementType === "ASSEMBLY",
            onshapeWholePartStudio: element.elementType === "PARTSTUDIO",
            sourceLibrary: "FRCDesignLib",
            sourceDocumentName: documentObj.name || ""
          },
          parts.length
        )
      );
    }
  }

  return parts;
}

const CATEGORY_ALIASES = [
  { category: "Bearings & Bushings", terms: ["bearing", "bearings", "bushing", "bushings", "roundbearing", "flangedbearing", "flangedbushing", "xcontact", "xcontactbearing"] },
  { category: "Fasteners", terms: ["fastener", "fasteners", "bolt", "bolts", "nut", "nuts", "screw", "screws", "washer", "washers"] },
  { category: "Gears", terms: ["gear", "gears"] },
  { category: "Pulleys & Belt Accessories", terms: ["pulley", "pulleys", "belt", "belts"] },
  { category: "Sprockets & Chain Accessories", terms: ["sprocket", "sprockets", "chain", "chains"] },
  { category: "Wheels", terms: ["wheel", "wheels", "flexwheel", "tractionwheel"] },
  { category: "Gearboxes", terms: ["gearbox", "gearboxes"] },
  { category: "Spacers & Standoffs", terms: ["spacer", "spacers", "standoff", "standoffs"] },
  { category: "Shaft & Bearing Accessories", terms: ["shaftaccessory", "shaftaccessories", "bearingaccessory", "bearingaccessories", "shaftcollar", "collar"] },
  { category: "Control System", terms: ["control", "roborio", "radio", "battery", "pdh", "pdp", "vrm", "pcm"] },
  { category: "Motors & Servos", terms: ["motor", "motors", "servo", "servos", "falcon", "kraken", "neo", "cim", "bag"] },
  { category: "Pneumatics", terms: ["pneumatic", "pneumatics", "solenoid", "cylinder", "compressor", "regulator"] },
  { category: "Sensors", terms: ["sensor", "sensors", "encoder", "gyro", "limelight", "camera"] },
  { category: "Structure", terms: ["structure", "plate", "gusset", "bracket"] },
  { category: "Extrusions & Shafts", terms: ["extrusion", "extrusions", "shaft", "shafts", "tube", "tubing", "maxtube", "maxspline"] },
  { category: "Swerve", terms: ["swerve", "mk4", "mk4i"] },
  { category: "Linear Mechanism Components", terms: ["linear", "elevator", "telescope", "telescoping"] },
  { category: "Bumper Mounting", terms: ["bumper", "bumpers"] },
  { category: "KrayonCAD", terms: ["krayoncad", "krayon"] }
];

function catalogCategories(catalogParts) {
  return [...new Set(catalogParts.map((part) => cleanString(part.category)).filter(Boolean))];
}

function categoryFromAlias(value, catalogParts) {
  const normalized = normalizedKey(value);
  if (!normalized) return "";

  const exact = catalogCategories(catalogParts).find((category) => normalizedKey(category) === normalized);
  if (exact) return exact;

  const match = CATEGORY_ALIASES.find((entry) => entry.terms.some((term) => normalized.includes(normalizedKey(term))));
  if (!match) return "";

  return catalogCategories(catalogParts).find((category) => category === match.category) || match.category;
}

function searchableTokens(value) {
  return cleanString(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .filter((token) => token.length > 2 && !["and", "the", "with", "for", "part", "team"].includes(token));
}

function catalogMatchScore(teamPart, catalogPart) {
  const teamName = normalizedKey(teamPart.name);
  const catalogName = normalizedKey(catalogPart.name);
  let score = 0;

  if (teamName && catalogName && (teamName === catalogName || teamName.includes(catalogName) || catalogName.includes(teamName))) score += 8;
  if (teamPart.partNumber && catalogPart.partNumber && normalizedKey(teamPart.partNumber) === normalizedKey(catalogPart.partNumber)) score += 10;
  if (teamPart.sku && catalogPart.sku && normalizedKey(teamPart.sku) === normalizedKey(catalogPart.sku)) score += 10;

  const teamCategory = categoryFromAlias(teamPart.category, [catalogPart]);
  if (teamCategory && teamCategory === catalogPart.category) score += 3;

  const teamTokens = new Set(searchableTokens(`${teamPart.category} ${teamPart.name} ${teamPart.notes}`));
  const catalogTokens = new Set(searchableTokens(`${catalogPart.category} ${catalogPart.name} ${catalogPart.tags?.join(" ")}`));
  for (const token of teamTokens) {
    if (catalogTokens.has(token)) score += 1;
  }

  return score;
}

function bestCatalogMatch(teamPart, catalogParts) {
  let best = null;
  let bestScore = 0;

  for (const catalogPart of catalogParts) {
    if (catalogPart.sourceLibrary && catalogPart.sourceLibrary !== "FRCDesignLib") continue;
    const score = catalogMatchScore(teamPart, catalogPart);
    if (score > bestScore) {
      best = catalogPart;
      bestScore = score;
    }
  }

  return bestScore >= 4 ? best : null;
}

function enrichTeamInventoryWithCatalog(catalogParts, inventory) {
  if (!catalogParts.length) return inventory;

  return inventory.map((part) => {
    const match = bestCatalogMatch(part, catalogParts);
    const aliasedCategory = categoryFromAlias(part.category, catalogParts);
    const category = match?.category || aliasedCategory || part.category;

    return {
      ...part,
      category,
      subcategory: part.subcategory || match?.subcategory || "",
      vendor: part.vendor || match?.vendor || "",
      vendorUrl: bestPurchaseUrl({ ...match, ...part, category, vendor: part.vendor || match?.vendor || "" }),
      categoryThumbnailUrl: part.categoryThumbnailUrl || match?.categoryThumbnailUrl || "",
      thumbnailUrl: part.thumbnailUrl || match?.thumbnailUrl || "",
      thumbnailUrls: Object.keys(part.thumbnailUrls || {}).length ? part.thumbnailUrls : match?.thumbnailUrls || part.thumbnailUrls,
      onshapeDocumentId: part.onshapeDocumentId || match?.onshapeDocumentId || "",
      onshapeVersionId: part.onshapeVersionId || match?.onshapeVersionId || "",
      onshapeMicroversionId: part.onshapeMicroversionId || match?.onshapeMicroversionId || "",
      onshapeWorkspaceId: part.onshapeWorkspaceId || match?.onshapeWorkspaceId || "",
      onshapeInstanceType: part.onshapeInstanceType || match?.onshapeInstanceType || "",
      onshapeElementId: part.onshapeElementId || match?.onshapeElementId || "",
      onshapePartId: part.onshapePartId || match?.onshapePartId || "",
      onshapeConfiguration: part.onshapeConfiguration || match?.onshapeConfiguration || "",
      onshapeIsAssembly: part.onshapeIsAssembly || Boolean(match?.onshapeIsAssembly),
      onshapeWholePartStudio: part.onshapeWholePartStudio || Boolean(match?.onshapeWholePartStudio),
      tags: [...new Set([...(part.tags || []), match?.name || "", match?.category || ""].filter(Boolean))],
      sourceDocumentName: match?.sourceDocumentName || part.sourceDocumentName
    };
  });
}

async function readCatalogFile() {
  try {
    const text = await fs.readFile(CATALOG_FILE, "utf8");
    const parsed = JSON.parse(text);
    return Array.isArray(parsed.inventory) ? parsed.inventory.map(normalizePart) : [];
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

async function writeCatalogFile(inventory, metadata = {}) {
  await fs.mkdir(path.dirname(CATALOG_FILE), { recursive: true });
  await fs.writeFile(
    CATALOG_FILE,
    JSON.stringify(
      {
        source: "FRCDesignLib",
        syncedAt: new Date().toISOString(),
        ...metadata,
        inventory
      },
      null,
      2
    )
  );
}

function findPart(state, partId) {
  return state.inventory.find((part) => part.id === partId);
}

function findOrder(state, partId) {
  return state.orders.find((order) => order.partId === partId);
}

function refreshOrdersFromInventory(state) {
  state.orders = state.orders
    .map((order) => {
      const part = findPart(state, order.partId);
      if (!part) return order;
      return {
        ...order,
        name: part.name,
        category: part.category,
        partNumber: part.partNumber,
        sku: part.sku,
        vendor: part.vendor,
        vendorUrl: bestPurchaseUrl(part)
      };
    })
    .filter((order) => order.needed > 0);
}

function upsertOrder(state, part, delta = 1, reason = "out_of_stock") {
  const now = new Date().toISOString();
  let order = findOrder(state, part.id);

  if (!order) {
    order = {
      partId: part.id,
      name: part.name,
      category: part.category,
      partNumber: part.partNumber,
      sku: part.sku,
      vendor: part.vendor,
      vendorUrl: part.vendorUrl,
      needed: 0,
      reason,
      addedAt: now,
      lastUsedAt: now
    };
    state.orders.push(order);
  }

  order.name = part.name;
  order.category = part.category;
  order.partNumber = part.partNumber;
  order.sku = part.sku;
  order.vendor = part.vendor;
  order.vendorUrl = bestPurchaseUrl(part);
  order.needed = Math.max(0, Math.floor(toNumber(order.needed, 0) + delta));
  order.reason = reason || order.reason;
  order.lastUsedAt = now;

  if (order.needed === 0) {
    state.orders = state.orders.filter((item) => item.partId !== part.id);
  }

  return order;
}

function recordUsage(state, part, data) {
  state.usageLog.unshift({
    id: crypto.randomUUID(),
    partId: part.id,
    name: part.name,
    partNumber: part.partNumber,
    timestamp: new Date().toISOString(),
    ...data
  });

  state.usageLog = state.usageLog.slice(0, 300);
}

function publicState(state) {
  return {
    ...state,
    inventory: state.inventory.map((part) => ({
      ...part,
      vendorUrl: bestPurchaseUrl(part),
      onshapeFeatureJson: part.onshapeFeatureJson ? "[configured]" : ""
    })),
    orders: state.orders.map((order) => ({ ...order, vendorUrl: bestPurchaseUrl(order) }))
  };
}

function parseContext(input = {}) {
  return {
    documentId: cleanString(input.documentId),
    workspaceId: cleanString(input.workspaceId || input.workspaceOrVersionId),
    workspaceOrVersion: cleanString(input.workspaceOrVersion || (input.workspaceId ? "w" : "")),
    workspaceOrVersionId: cleanString(input.workspaceOrVersionId || input.workspaceId),
    elementId: cleanString(input.elementId || input.tabElementId),
    server: cleanString(input.server) || process.env.ONSHAPE_BASE_URL || "https://cad.onshape.com",
    configuration: cleanString(input.configuration)
  };
}

function hasWritableContext(context) {
  return Boolean(context.documentId && context.workspaceOrVersionId && context.elementId && (!context.workspaceOrVersion || context.workspaceOrVersion === "w"));
}

function onshapeBaseUrl(context) {
  return (context.server || process.env.ONSHAPE_BASE_URL || "https://cad.onshape.com").replace(/\/$/, "");
}

function onshapeContentType() {
  return "application/json;charset=UTF-8; qs=0.09";
}

function createApiKeySignature(method, fullUrl, nonce, authDate, contentType, accessKey, secretKey) {
  const url = new URL(fullUrl);
  const pathName = url.pathname;
  const query = url.search ? url.search.slice(1) : "";
  const text = `${method}\n${nonce}\n${authDate}\n${contentType}\n${pathName}\n${query}\n`.toLowerCase();
  const hmac = crypto.createHmac("sha256", secretKey).update(text).digest("base64");
  return `On ${accessKey}:HmacSHA256:${hmac}`;
}

function onshapeHeaders(method, fullUrl) {
  const contentType = onshapeContentType();
  const headers = {
    Accept: "application/json;charset=UTF-8; qs=0.09",
    "Content-Type": contentType
  };

  if (process.env.ONSHAPE_OAUTH_TOKEN) {
    headers.Authorization = `Bearer ${process.env.ONSHAPE_OAUTH_TOKEN}`;
    return headers;
  }

  if (process.env.ONSHAPE_ACCESS_KEY && process.env.ONSHAPE_SECRET_KEY) {
    const nonce = crypto.randomBytes(18).toString("hex").slice(0, 25);
    const authDate = new Date().toUTCString();
    headers.Date = authDate;
    headers["On-Nonce"] = nonce;
    headers.Authorization = createApiKeySignature(
      method,
      fullUrl,
      nonce,
      authDate,
      contentType,
      process.env.ONSHAPE_ACCESS_KEY,
      process.env.ONSHAPE_SECRET_KEY
    );
    return headers;
  }

  if (process.env.ONSHAPE_BASIC_AUTH) {
    headers.Authorization = `Basic ${process.env.ONSHAPE_BASIC_AUTH}`;
  }

  return headers;
}

function hasOnshapeAuth() {
  return Boolean(
    process.env.ONSHAPE_OAUTH_TOKEN ||
      (process.env.ONSHAPE_ACCESS_KEY && process.env.ONSHAPE_SECRET_KEY) ||
      process.env.ONSHAPE_BASIC_AUTH
  );
}

async function onshapeRequest(context, method, apiPath, body) {
  const base = onshapeBaseUrl(context);
  const fullUrl = `${base}${apiPath}`;
  const headers = onshapeHeaders(method, fullUrl);
  const response = await fetch(fullUrl, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    redirect: "manual"
  });

  if ([307, 308].includes(response.status)) {
    const location = response.headers.get("location");
    if (!location) throw new Error(`Onshape returned ${response.status} without a redirect location.`);
    const redirectedHeaders = onshapeHeaders(method, location);
    const redirected = await fetch(location, {
      method,
      headers: redirectedHeaders,
      body: body ? JSON.stringify(body) : undefined
    });
    return readOnshapeResponse(redirected, { method, path: apiPath, body });
  }

  return readOnshapeResponse(response, { method, path: apiPath, body });
}

async function readOnshapeResponse(response, request = undefined) {
  const text = await response.text();
  let data = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  if (!response.ok) {
    const error = new Error(`Onshape API returned ${response.status}.`);
    error.statusCode = response.status;
    error.details = { response: data, request };
    throw error;
  }

  return data;
}

function sourceIsConfigured(part) {
  return Boolean(
    part.onshapeDocumentId &&
      part.onshapeElementId &&
      (part.onshapeVersionId || part.onshapeMicroversionId || part.onshapeWorkspaceId) &&
      (part.onshapePartId || part.onshapeWholePartStudio || part.onshapeIsAssembly)
  );
}

function sourceInstance(part) {
  if (part.onshapeInstanceType === "w" && part.onshapeWorkspaceId) {
    return { type: "w", id: part.onshapeWorkspaceId, apiKey: "workspaceId" };
  }
  if (part.onshapeInstanceType === "m" && part.onshapeMicroversionId) {
    return { type: "m", id: part.onshapeMicroversionId, apiKey: "microversionId" };
  }
  if (part.onshapeVersionId) {
    return { type: "v", id: part.onshapeVersionId, apiKey: "versionId" };
  }
  if (part.onshapeWorkspaceId) {
    return { type: "w", id: part.onshapeWorkspaceId, apiKey: "workspaceId" };
  }
  if (part.onshapeMicroversionId) {
    return { type: "m", id: part.onshapeMicroversionId, apiKey: "microversionId" };
  }
  return null;
}

function assemblyPayload(part) {
  const instance = sourceInstance(part);
  const payload = {
    documentId: part.onshapeDocumentId,
    elementId: part.onshapeElementId
  };

  if (part.onshapePartId) payload.partId = part.onshapePartId;
  if (instance) payload[instance.apiKey] = instance.id;
  if (part.onshapeConfiguration) payload.configuration = part.onshapeConfiguration;
  if (part.partNumber) payload.partNumber = part.partNumber;
  if (part.onshapeIsAssembly) {
    payload.isAssembly = true;
  } else {
    payload.includePartTypes = ["PARTS", "COMPOSITE_PARTS"];
    if (part.onshapeWholePartStudio) payload.isWholePartStudio = true;
  }

  return payload;
}

function escapeFeatureName(name) {
  return cleanString(name).replace(/#/g, "##") || "Derived part";
}

function sourceNamespace(part) {
  const instance = sourceInstance(part);
  const microversionId = part.onshapeMicroversionId;

  if (!instance || !microversionId) return "";

  return `d${part.onshapeDocumentId}::${instance.type}${instance.id}::e${part.onshapeElementId}::m${microversionId}`;
}

function derivedFeaturePayload(part) {
  const namespace = sourceNamespace(part);
  if (!namespace || part.onshapeIsAssembly) return null;
  const partStudioParameter = {
    btType: "BTMParameterReferencePartStudio-3302",
    partQuery: {
      btType: "BTMParameterQueryList-148",
      queries: [
        {
          btType: "BTMIndividualQuery-138",
          queryString:
            "query=qUnion(qAllModifiableSolidBodies(), qAllModifiableSolidBodies()->qOwnedByBody(EntityType.BODY)->qBodyType(BodyType.MATE_CONNECTOR), qAllModifiableSolidBodies()->qCompositePartsContaining());"
        }
      ],
      parameterId: "partQuery"
    },
    namespace,
    parameterId: "partStudio"
  };

  if (part.onshapeConfiguration) {
    partStudioParameter.configuration = part.onshapeConfiguration;
  }

  return featureDefinitionCall({
    btType: "BTMFeature-134",
    name: escapeFeatureName(part.name),
    featureType: "importDerived",
    parameters: [
      partStudioParameter,
      {
        btType: "BTMParameterEnum-145",
        enumName: "DerivedPlacementType",
        value: "AT_ORIGIN",
        parameterId: "placement"
      },
      {
        btType: "BTMParameterBoolean-144",
        value: false,
        parameterId: "includeMateConnectors"
      }
    ]
  });
}

function featureDefinitionCall(feature) {
  return {
    btType: "BTFeatureDefinitionCall-1406",
    feature
  };
}

function normalizeFeatureCall(parsed) {
  if (parsed && parsed.btType === "BTFeatureDefinitionCall-1406" && parsed.feature) {
    return parsed;
  }

  if (parsed && parsed.feature) {
    return featureDefinitionCall(parsed.feature);
  }

  return featureDefinitionCall(parsed);
}

function featurePayloadForPart(part) {
  if (part.onshapeFeatureJson) {
    let parsed;
    try {
      parsed = typeof part.onshapeFeatureJson === "string" ? JSON.parse(part.onshapeFeatureJson) : part.onshapeFeatureJson;
    } catch (error) {
      throw Object.assign(new Error("onshapeFeatureJson is not valid JSON."), { statusCode: 400 });
    }
    return normalizeFeatureCall(parsed);
  }

  return derivedFeaturePayload(part);
}

async function insertIntoOnshape(part, targetType, targetContext) {
  const context = parseContext(targetContext);
  const normalizedTargetType = targetType === "partstudio" ? "partstudio" : "assembly";

  if (process.env.ONSHAPE_DRY_RUN === "1") {
    return { ok: true, dryRun: true, targetType: normalizedTargetType, reason: "ONSHAPE_DRY_RUN=1" };
  }

  if (!hasWritableContext(context)) {
    return { ok: true, dryRun: true, targetType: normalizedTargetType, reason: "Missing writable Onshape document/workspace/element context." };
  }

  if (!hasOnshapeAuth()) {
    return { ok: true, dryRun: true, targetType: normalizedTargetType, reason: "No Onshape credentials are configured on the server." };
  }

  if (normalizedTargetType === "partstudio") {
    const featureCall = featurePayloadForPart(part);
    if (!featureCall) {
      return {
        ok: true,
        dryRun: true,
        targetType: normalizedTargetType,
        reason: "Part Studio derive needs a source Part Studio with version/workspace and microversion IDs."
      };
    }

    const apiPath = `/api/v9/partstudios/d/${context.documentId}/w/${context.workspaceOrVersionId}/e/${context.elementId}/features`;
    const data = await onshapeRequest(context, "POST", apiPath, featureCall);
    return { ok: true, dryRun: false, targetType: normalizedTargetType, onshape: data };
  }

  if (!sourceIsConfigured(part)) {
    return { ok: true, dryRun: true, targetType: normalizedTargetType, reason: "This row does not have enough Onshape source IDs to insert through the API." };
  }

  const apiPath = `/api/v9/assemblies/d/${context.documentId}/w/${context.workspaceOrVersionId}/e/${context.elementId}/instances`;
  const data = await onshapeRequest(context, "POST", apiPath, assemblyPayload(part));
  return { ok: true, dryRun: false, targetType: normalizedTargetType, onshape: data };
}

async function handleApi(req, res, pathname) {
  if (req.method === "GET" && pathname === "/api/state") {
    const state = await readState();
    sendJson(res, 200, { ok: true, state: publicState(state) });
    return;
  }

  if (req.method === "POST" && pathname === "/api/inventory") {
    const body = await readBody(req);
    if (!Array.isArray(body.inventory)) {
      sendError(res, 400, "Expected inventory to be an array.");
      return;
    }

    const state = await readState();
    const mode = cleanString(body.mode) || "overlay";
    const normalizedIncoming = body.inventory.map((row, index) => {
      const part = normalizePart(row, index);
      return { ...part, sourceLibrary: part.sourceLibrary || cleanString(body.sourceName) || "CSV Import" };
    });
    const incomingInventory = enrichTeamInventoryWithCatalog(
      state.inventory.filter((part) => part.sourceLibrary === "FRCDesignLib"),
      normalizedIncoming
    );
    state.inventory =
      mode === "replace" || state.inventory.length === 0
        ? incomingInventory
        : overlayInventory(state.inventory, incomingInventory);
    state.settings = {
      ...state.settings,
      sourceName: cleanString(body.sourceName),
      sheetUrl: cleanString(body.sheetUrl),
      updatedAt: new Date().toISOString()
    };

    refreshOrdersFromInventory(state);

    const orderSheet = await writeStateAndSyncOrders(state);
    sendJson(res, 200, { ok: true, state: publicState(state), orderSheet });
    return;
  }

  if (req.method === "POST" && pathname === "/api/catalog/frcdesignlib") {
    const body = await readBody(req);
    let catalogParts = [];

    if (Array.isArray(body)) {
      catalogParts = body.map(normalizePart);
    } else if (Array.isArray(body.inventory)) {
      catalogParts = body.inventory.map(normalizePart);
    } else if (body.library || body.documents || body.elements) {
      catalogParts = transformFrcDesignLibrary(body.library || body);
    } else {
      sendError(res, 400, "Expected FRCDesignApp library JSON or normalized inventory rows.");
      return;
    }

    if (toBoolean(body.preview)) {
      sendJson(res, 200, {
        ok: true,
        count: catalogParts.length,
        inventory: catalogParts.map((part) => ({
          ...part,
          onshapeFeatureJson: part.onshapeFeatureJson ? "[configured]" : ""
        }))
      });
      return;
    }

    const state = await readState();
    state.inventory = overlayInventory(catalogParts, state.inventory);
    state.settings = {
      ...state.settings,
      libraryName: "6995Lib",
      sourceName: "FRCDesignLib catalog",
      updatedAt: new Date().toISOString()
    };

    await writeCatalogFile(catalogParts, { count: catalogParts.length });
    await writeState(state);
    sendJson(res, 200, { ok: true, count: catalogParts.length, state: publicState(state) });
    return;
  }

  if (req.method === "POST" && pathname === "/api/catalog/frcdesignlib/sync") {
    const body = await readBody(req);
    const sourceUrl = cleanString(body.url) || process.env.FRC_DESIGN_APP_LIBRARY_URL;
    if (!/^https?:\/\//i.test(sourceUrl || "")) {
      sendError(
        res,
        400,
        "Set FRC_DESIGN_APP_LIBRARY_URL or pass a URL for a FRCDesignApp /api/library/frc-design-lib JSON payload."
      );
      return;
    }

    const headers = { Accept: "application/json" };
    if (process.env.FRC_DESIGN_APP_COOKIE) headers.Cookie = process.env.FRC_DESIGN_APP_COOKIE;
    if (process.env.FRC_DESIGN_APP_AUTHORIZATION) headers.Authorization = process.env.FRC_DESIGN_APP_AUTHORIZATION;

    const response = await fetch(sourceUrl, { headers });
    if (!response.ok) {
      sendError(res, 502, `FRCDesignLib sync failed. Remote server returned ${response.status}.`);
      return;
    }

    const payload = await response.json();
    const catalogParts = transformFrcDesignLibrary(payload);
    const state = await readState();
    state.inventory = overlayInventory(catalogParts, state.inventory);
    state.settings = {
      ...state.settings,
      libraryName: "6995Lib",
      sourceName: sourceUrl,
      updatedAt: new Date().toISOString()
    };

    await writeCatalogFile(catalogParts, { sourceUrl, count: catalogParts.length });
    await writeState(state);
    sendJson(res, 200, { ok: true, count: catalogParts.length, state: publicState(state) });
    return;
  }

  if (req.method === "POST" && pathname === "/api/catalog/load-cache") {
    const catalogParts = await readCatalogFile();
    if (!catalogParts.length) {
      sendError(res, 404, "No cached FRCDesignLib catalog found at data/frcdesignlib-catalog.json.");
      return;
    }

    const state = await readState();
    state.inventory = overlayInventory(catalogParts, state.inventory);
    state.settings = {
      ...state.settings,
      libraryName: "6995Lib",
      sourceName: "Cached FRCDesignLib catalog",
      updatedAt: new Date().toISOString()
    };
    await writeState(state);
    sendJson(res, 200, { ok: true, count: catalogParts.length, state: publicState(state) });
    return;
  }

  if (req.method === "POST" && pathname === "/api/team-sheet/sync") {
    const body = await readBody(req);
    const state = await readState();
    const sheetUrl = cleanString(body.url) || state.settings.teamSheetUrl || process.env.TEAM_SHEET_URL;

    if (!/^https?:\/\//i.test(sheetUrl || "")) {
      sendError(res, 400, "Enter the team Google Sheet URL or set TEAM_SHEET_URL on the server.");
      return;
    }

    const tabs = await resolveTeamSheetTabs(body.tabs || process.env.TEAM_SHEET_TABS, sheetUrl);

    const syncedTabs = [];
    const inventory = [];

    for (const tab of tabs) {
      const csvUrl = tab.url ? googleCsvUrl(tab.url, tab.gid) : googleCsvUrl(sheetUrl, tab.gid);
      const csvText = await fetchCsvText(csvUrl);
      const category = tab.name || cleanString(body.category) || "Team Inventory";
      const parts = csvToInventory(csvText, { category, sourceLibrary: "Team Sheet" });
      inventory.push(...parts);
      syncedTabs.push({ name: category, gid: tab.gid || gidFromUrl(tab.url), count: parts.length });
    }

    const mode = cleanString(body.mode) || "team-source";
    const baseInventory =
      mode === "overlay"
        ? state.inventory
        : state.inventory
            .filter((part) => part.sourceLibrary !== "Team Sheet")
            .map((part) =>
              part.sourceLibrary === "FRCDesignLib"
                ? { ...part, stock: 0, minimumStock: 0 }
                : part
            );

    const catalogParts = baseInventory.filter((part) => part.sourceLibrary === "FRCDesignLib");
    state.inventory = overlayInventory(baseInventory, enrichTeamInventoryWithCatalog(catalogParts, inventory));
    state.settings = {
      ...state.settings,
      sourceName: "Team inventory sheet",
      sheetUrl,
      teamSheetUrl: sheetUrl,
      teamSheetTabs: syncedTabs,
      teamSheetUpdatedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    refreshOrdersFromInventory(state);
    const orderSheet = await writeStateAndSyncOrders(state);
    sendJson(res, 200, {
      ok: true,
      count: inventory.length,
      tabs: syncedTabs,
      orderSheet,
      state: publicState(state)
    });
    return;
  }

  if (req.method === "POST" && pathname === "/api/sheet") {
    const body = await readBody(req);
    const sheetUrl = googleCsvUrl(cleanString(body.url), cleanString(body.gid));
    if (!/^https?:\/\//i.test(sheetUrl)) {
      sendError(res, 400, "Enter a published Google Sheets CSV URL or another HTTP CSV URL.");
      return;
    }

    const csvText = await fetchCsvText(sheetUrl);
    sendJson(res, 200, { ok: true, csvText });
    return;
  }

  if (req.method === "POST" && pathname === "/api/insert") {
    const body = await readBody(req);
    const state = await readState();
    const part = findPart(state, cleanString(body.partId));

    if (!part) {
      sendError(res, 404, "Part was not found.");
      return;
    }

    const tracksStock = !isStockExempt(part);
    const stockBefore = Math.max(0, Math.floor(toNumber(part.stock, 0)));
    const insertResult = await insertIntoOnshape(part, body.targetType, body.targetContext);
    let order = null;

    if (!tracksStock) {
      part.stock = stockBefore;
    } else if (stockBefore > 0) {
      part.stock = stockBefore - 1;
    } else {
      order = upsertOrder(state, part, 1, "out_of_stock_insert");
    }

    recordUsage(state, part, {
      action: "insert",
      stockBefore,
      stockAfter: part.stock,
      tracksStock,
      targetType: insertResult.targetType,
      dryRun: Boolean(insertResult.dryRun),
      result: insertResult.dryRun ? "reserved" : "inserted",
      reason: insertResult.reason || ""
    });

    const orderSheet = await writeStateAndSyncOrders(state);
    sendJson(res, 200, { ok: true, state: publicState(state), insert: insertResult, order, orderSheet });
    return;
  }

  if (req.method === "POST" && pathname === "/api/stock") {
    const body = await readBody(req);
    const state = await readState();
    const part = findPart(state, cleanString(body.partId));

    if (!part) {
      sendError(res, 404, "Part was not found.");
      return;
    }

    const before = Math.max(0, Math.floor(toNumber(part.stock, 0)));
    if (body.stock !== undefined) {
      part.stock = Math.max(0, Math.floor(toNumber(body.stock, before)));
    } else {
      part.stock = Math.max(0, before + Math.floor(toNumber(body.delta, 0)));
    }

    recordUsage(state, part, {
      action: "stock_adjust",
      stockBefore: before,
      stockAfter: part.stock,
      delta: part.stock - before,
      result: "updated"
    });

    await writeState(state);
    sendJson(res, 200, { ok: true, state: publicState(state) });
    return;
  }

  if (req.method === "POST" && pathname === "/api/order") {
    const body = await readBody(req);
    const state = await readState();
    const part = findPart(state, cleanString(body.partId));

    if (!part) {
      sendError(res, 404, "Part was not found.");
      return;
    }

    upsertOrder(state, part, Math.floor(toNumber(body.delta, 1)), cleanString(body.reason) || "manual");
    const orderSheet = await writeStateAndSyncOrders(state);
    sendJson(res, 200, { ok: true, state: publicState(state), orderSheet });
    return;
  }

  if (req.method === "POST" && pathname === "/api/orders/sync") {
    const state = await readState();
    const orderSheet = await syncOrdersToGoogleSheet(state);
    if (orderSheet.ok) {
      await writeState(state);
    }
    sendJson(res, 200, { ok: true, orderSheet, state: publicState(state) });
    return;
  }

  if (req.method === "POST" && pathname === "/api/order/resolve") {
    const body = await readBody(req);
    const state = await readState();
    state.orders = state.orders.filter((order) => order.partId !== cleanString(body.partId));
    const orderSheet = await writeStateAndSyncOrders(state);
    sendJson(res, 200, { ok: true, state: publicState(state), orderSheet });
    return;
  }

  sendError(res, 404, "API route not found.");
}

async function handleStatic(req, res, pathname) {
    const relativePath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
    const safePath = path.normalize(relativePath).replace(/^(\.\.(\/|\\|$))+/, "");
    let staticRoot = PUBLIC_DIR;

    try {
      await fs.access(path.join(DIST_DIR, "index.html"));
      staticRoot = DIST_DIR;
    } catch {
      staticRoot = PUBLIC_DIR;
    }

    let filePath = path.join(staticRoot, safePath);

    if (!filePath.startsWith(staticRoot)) {
      sendError(res, 403, "Forbidden.");
      return;
    }

    try {
      const data = await fs.readFile(filePath);
    const extension = path.extname(filePath).toLowerCase();
    send(res, 200, data, {
      "Content-Type": MIME_TYPES[extension] || "application/octet-stream",
      "Cache-Control": extension === ".html" ? "no-store" : "public, max-age=60"
    });
  } catch (error) {
    if (error.code === "ENOENT") {
      if (staticRoot === DIST_DIR && !path.extname(filePath)) {
        try {
          const data = await fs.readFile(path.join(DIST_DIR, "index.html"));
          send(res, 200, data, {
            "Content-Type": MIME_TYPES[".html"],
            "Cache-Control": "no-store"
          });
          return;
        } catch {
          // Fall through to the normal 404.
        }
      }

      sendError(res, 404, "Not found.");
      return;
    }
    throw error;
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const requestUrl = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    if (requestUrl.pathname.startsWith("/api/")) {
      await handleApi(req, res, requestUrl.pathname);
      return;
    }

    await handleStatic(req, res, requestUrl.pathname);
  } catch (error) {
    const status = error.statusCode || 500;
    console.error(error);
    sendError(res, status, error.message || "Internal server error.", error.details);
  }
});

server.listen(PORT, () => {
  console.log(`6995Lib running at http://127.0.0.1:${PORT}`);
});
