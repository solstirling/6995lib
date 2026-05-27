import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import "@blueprintjs/core/lib/css/blueprint.css";
import "@blueprintjs/icons/lib/css/blueprint-icons.css";
import "./main.scss";

import {
  Alignment,
  Button,
  ButtonVariant,
  BlueprintProvider,
  Card,
  CardList,
  Classes,
  Collapse,
  ControlGroup,
  Dialog,
  DialogBody,
  DialogFooter,
  FormGroup,
  H5,
  Icon,
  InputGroup,
  Intent,
  Menu,
  MenuDivider,
  MenuItem,
  type MaybeElement,
  Navbar,
  NavbarDivider,
  NavbarGroup,
  OverlayToaster,
  Section,
  SectionCard,
  Tag
} from "@blueprintjs/core";

import nomadLogo from "/nomad-logo.svg";

type ElementType = "ASSEMBLY" | "PARTSTUDIO";
type TargetType = "assembly" | "partstudio";

interface InventoryPart {
  id: string;
  name: string;
  category: string;
  subcategory: string;
  sku: string;
  partNumber: string;
  description: string;
  stock: number;
  unit: string;
  minimumStock: number;
  vendor: string;
  vendorUrl: string;
  categoryThumbnailUrl: string;
  thumbnailUrl: string;
  thumbnailUrls: Record<string, string>;
  tags: string[];
  notes: string;
  onshapeDocumentId: string;
  onshapeVersionId: string;
  onshapeMicroversionId: string;
  onshapeWorkspaceId: string;
  onshapeInstanceType: string;
  onshapeElementId: string;
  onshapePartId: string;
  onshapeConfiguration: string;
  onshapeIsAssembly: boolean;
  onshapeWholePartStudio: boolean;
  onshapeFeatureJson: string;
  sourceLibrary: string;
  sourceDocumentName: string;
}

interface OrderItem {
  partId: string;
  name: string;
  category: string;
  partNumber: string;
  sku: string;
  vendor: string;
  vendorUrl: string;
  needed: number;
  reason: string;
  addedAt: string;
  lastUsedAt: string;
}

interface ServerState {
  inventory: InventoryPart[];
  orders: OrderItem[];
  usageLog: unknown[];
  settings: {
    libraryName: string;
    sourceName: string;
    sheetUrl: string;
    teamSheetUrl: string;
    teamSheetTabs: { name: string; gid: string; count: number }[];
    teamSheetUpdatedAt: string | null;
    orderSheetTab: string;
    orderSheetUpdatedAt: string | null;
    updatedAt: string | null;
  };
}

interface OnshapeContext {
  documentId: string;
  workspaceId: string;
  workspaceOrVersion: string;
  workspaceOrVersionId: string;
  elementId: string;
  server: string;
  configuration: string;
}

interface CategoryStats {
  category: string;
  count: number;
  stock: number;
  out: number;
  thumbnailUrl: string;
}

interface PartGroup {
  id: string;
  name: string;
  category: string;
  parts: InventoryPart[];
  thumbnailPart: InventoryPart;
  vendors: string[];
  stock: number;
  out: number;
  tracked: boolean;
  variantCount: number;
}

const toaster = await OverlayToaster.create({
  maxToasts: 3,
  position: "bottom"
});

const defaultState: ServerState = {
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

const fieldAliases: Record<string, string[]> = {
  id: ["id", "libraryid", "inventoryid"],
  name: ["name", "part", "title", "item", "partname", "wheeltype", "belttype", "pulleytype", "geartype", "motor", "product"],
  category: ["category", "type", "group"],
  subcategory: ["subcategory", "subtype", "subgroup"],
  sku: ["sku", "vendorsku", "vendorpart", "vendorpartnumber"],
  partNumber: ["partnumber", "partno", "teamnumber", "number"],
  description: ["description", "desc"],
  configurationGroup: ["configurationgroup", "libraryitem", "frcdesignlibitem", "baseitem", "basepart", "configuredpart", "partfamily", "itemtype"],
  variantName: ["variant", "option", "dimensions", "size", "configurationoption", "configoption"],
  stock: ["stock", "qty", "quantity", "onhand", "count", "inventory"],
  unit: ["unit", "units"],
  minimumStock: ["minimumstock", "minstock", "reorderpoint", "minimum", "min"],
  vendor: ["vendor", "supplier", "source"],
  vendorUrl: ["vendorurl", "vendorlink", "purchaseurl", "url", "link", "orderlink"],
  notes: ["notes", "info", "comments"],
  categoryThumbnailUrl: ["categorythumbnailurl", "documentthumbnailurl", "categoryimage", "documentimage"],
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

function App() {
  const [state, setState] = useState<ServerState>(defaultState);
  const [searchQuery, setSearchQuery] = useState("");
  const [showVendorFilters, setShowVendorFilters] = useState(false);
  const [vendorFilters, setVendorFilters] = useState<string[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string | undefined>();
  const [selectedGroup, setSelectedGroup] = useState<PartGroup | undefined>();
  const [targetType] = useState<TargetType>(getDefaultTargetType());
  const [importOpen, setImportOpen] = useState(false);
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [csvText, setCsvText] = useState("");
  const [sheetUrl, setSheetUrl] = useState("");
  const [isBusy, setIsBusy] = useState(false);

  const context = useMemo(parseOnshapeContext, []);
  const categories = useMemo(() => categoryStats(state.inventory), [state.inventory]);
  const vendors = useMemo(
    () => [...new Set(state.inventory.map((part) => part.vendor).filter(Boolean))].sort(),
    [state.inventory]
  );

  const filteredGroups = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const parts = state.inventory
      .filter((part) => {
        if (selectedCategory && part.category !== selectedCategory) return false;
        if (vendorFilters.length && !vendorFilters.includes(part.vendor)) return false;
        if (!query) return true;
        return [
          part.name,
          part.category,
          part.subcategory,
          part.sku,
          part.partNumber,
          part.description,
          part.vendor,
          ...(part.tags || [])
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(query);
      })
      .sort(comparePartAvailability);
    return groupInventoryParts(parts);
  }, [state.inventory, searchQuery, selectedCategory, vendorFilters]);

  useEffect(() => {
    loadState().then(setState).catch(showError);
    sendOnshapeInit(context);
  }, [context]);

  const currentTitle = searchQuery
    ? "Search Results"
    : selectedCategory
      ? selectedCategory
      : "6995Lib";

  return (
    <div className="bp6-dark app-background">
      <AppNavbar
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        showVendorFilters={showVendorFilters}
        setShowVendorFilters={setShowVendorFilters}
        vendorFilters={vendorFilters}
        setImportOpen={setImportOpen}
        setOrdersOpen={setOrdersOpen}
      />
      <Collapse isOpen={showVendorFilters} className="vendor-filter-collapse">
        <VendorFilters
          vendors={vendors}
          selected={vendorFilters}
          onChange={setVendorFilters}
        />
      </Collapse>
      <main className="app-content app-dark-background">
        <ListContainer
          icon={<Icon icon={searchQuery ? "search" : "manual"} className={searchQuery ? undefined : "frc-design-green"} />}
          title={currentTitle}
          isOpen
          rightElement={
            selectedCategory || searchQuery ? (
              <Button
                icon="arrow-left"
                text="Library"
                variant={ButtonVariant.MINIMAL}
                onClick={() => {
                  setSelectedCategory(undefined);
                  setSearchQuery("");
                }}
              />
            ) : undefined
          }
        >
          {searchQuery || selectedCategory ? (
            <ElementList
              groups={filteredGroups}
              onOpen={setSelectedGroup}
            />
          ) : (
            <CategoryList
              categories={categories}
              onSelect={(category) => setSelectedCategory(category)}
            />
          )}
        </ListContainer>

        <ListContainer
          icon={<Icon icon="shopping-cart" intent={state.orders.length ? Intent.WARNING : Intent.NONE} />}
          title="Need To Order"
          isOpen={state.orders.length > 0}
          rightElement={
            <Button
              text={`${state.orders.length}`}
              icon="clipboard"
              variant={ButtonVariant.MINIMAL}
              onClick={() => setOrdersOpen(true)}
            />
          }
        >
          <OrderSummary orders={state.orders} onOpen={() => setOrdersOpen(true)} />
        </ListContainer>
      </main>

      <InsertDialog
        group={selectedGroup}
        targetType={targetType}
        context={context}
        onClose={() => setSelectedGroup(undefined)}
        onState={setState}
      />

      <ImportDialog
        isOpen={importOpen}
        csvText={csvText}
        sheetUrl={sheetUrl || state.settings.teamSheetUrl || state.settings.sheetUrl}
        isBusy={isBusy}
        setCsvText={setCsvText}
        setSheetUrl={setSheetUrl}
        setIsBusy={setIsBusy}
        onClose={() => setImportOpen(false)}
        onState={setState}
      />

      <OrdersDialog
        isOpen={ordersOpen}
        orders={state.orders}
        onClose={() => setOrdersOpen(false)}
        onState={setState}
      />
    </div>
  );
}

function AppNavbar(props: {
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  showVendorFilters: boolean;
  setShowVendorFilters: (show: boolean) => void;
  vendorFilters: string[];
  setImportOpen: (open: boolean) => void;
  setOrdersOpen: (open: boolean) => void;
}) {
  return (
    <Navbar className="app-navbar">
      <NavbarGroup>
        <img src={nomadLogo} alt="Nomad Team 6995" className="frc-design-icon" />
        <NavbarDivider />
        <ControlGroup>
          <Button
            icon="filter"
            aria-label="Vendor filters"
            variant={ButtonVariant.MINIMAL}
            active={props.showVendorFilters}
            intent={props.vendorFilters.length ? Intent.PRIMARY : Intent.NONE}
            onClick={() => props.setShowVendorFilters(!props.showVendorFilters)}
          />
          <InputGroup
            type="search"
            leftIcon="search"
            placeholder="Search library..."
            className="search-bar"
            value={props.searchQuery}
            onValueChange={props.setSearchQuery}
            rightElement={
              props.searchQuery ? (
                <Button
                  icon="cross-circle"
                  variant={ButtonVariant.MINIMAL}
                  onClick={() => props.setSearchQuery("")}
                />
              ) : undefined
            }
          />
        </ControlGroup>
      </NavbarGroup>
      <NavbarGroup align={Alignment.RIGHT}>
        <Button
          icon="shopping-cart"
          aria-label="Need to order"
          variant={ButtonVariant.MINIMAL}
          onClick={() => props.setOrdersOpen(true)}
        />
        <Button
          icon="cog"
          aria-label="Import inventory"
          variant={ButtonVariant.MINIMAL}
          onClick={() => props.setImportOpen(true)}
        />
      </NavbarGroup>
    </Navbar>
  );
}

function VendorFilters(props: {
  vendors: string[];
  selected: string[];
  onChange: (vendors: string[]) => void;
}) {
  if (!props.vendors.length) return null;

  return (
    <div className="vendor-filter-tags">
      {props.vendors.map((vendor) => {
        const active = props.selected.includes(vendor);
        return (
          <Tag
            key={vendor}
            interactive
            intent={active ? Intent.PRIMARY : Intent.NONE}
            onClick={() =>
              props.onChange(
                active
                  ? props.selected.filter((item) => item !== vendor)
                  : [...props.selected, vendor]
              )
            }
          >
            {vendor}
          </Tag>
        );
      })}
    </div>
  );
}

function ListContainer(props: {
  icon: MaybeElement;
  title: string;
  isOpen: boolean;
  children: React.ReactNode;
  rightElement?: React.ReactNode;
}) {
  const [isOpen, setIsOpen] = useState(props.isOpen);
  return (
    <Section
      icon={props.icon}
      title={props.title}
      onClick={() => setIsOpen(!isOpen)}
      rightElement={
        <div className="section-right" onClick={(event) => event.stopPropagation()}>
          {props.rightElement}
          <Icon icon={isOpen ? "chevron-up" : "chevron-down"} className={Classes.TEXT_MUTED} />
        </div>
      }
    >
      <SectionCard padded={false} onClick={(event) => event.stopPropagation()}>
        <Collapse isOpen={isOpen}>
          <CardList compact bordered={false}>{props.children}</CardList>
        </Collapse>
      </SectionCard>
    </Section>
  );
}

function CategoryList(props: {
  categories: CategoryStats[];
  onSelect: (category: string) => void;
}) {
  if (!props.categories.length) {
    return <ZeroState title="No inventory loaded" actionText="Use the cog to import CSV or Google Sheets." />;
  }

  return (
    <>
      {props.categories.map((category) => (
        <Card
          key={category.category}
          className="item-card"
          interactive
          onClick={() => props.onSelect(category.category)}
        >
          <CardTitle
            title={category.category}
            subtitle={
              category.stock || category.out
                ? `${category.count} parts | ${category.stock} on hand`
                : `${category.count} parts`
            }
            icon={<CategoryThumb category={category} />}
          />
          <div className="item-card-right-content">
            {category.out > 0 && <Tag intent={Intent.WARNING}>{category.out} out</Tag>}
            <Icon icon="arrow-right" className={Classes.TEXT_MUTED} />
          </div>
        </Card>
      ))}
    </>
  );
}

function ElementList(props: {
  groups: PartGroup[];
  onOpen: (group: PartGroup) => void;
}) {
  if (!props.groups.length) {
    return <ZeroState title="No matching parts" />;
  }

  return (
    <>
      {props.groups.map((group) => (
        <ElementCard
          key={group.id}
          group={group}
          onOpen={props.onOpen}
        />
      ))}
    </>
  );
}

function ElementCard(props: {
  group: PartGroup;
  onOpen: (group: PartGroup) => void;
}) {
  const isOut = props.group.tracked && props.group.stock <= 0;

  return (
    <Card
      className={`item-card element-card ${isOut ? "out-of-stock" : ""}`}
      interactive
      onClick={() => props.onOpen(props.group)}
    >
      <CardTitle
        title={props.group.name}
        subtitle={groupSubtitle(props.group)}
        icon={<PartThumb part={props.group.thumbnailPart} />}
      />
      <div className="item-card-right-content">
        <GroupStockTag group={props.group} />
        <Button
          icon="more"
          aria-label="More actions"
          variant={ButtonVariant.MINIMAL}
          onClick={(event) => event.stopPropagation()}
        />
      </div>
    </Card>
  );
}

function CardTitle(props: {
  title: string;
  subtitle?: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="card-title">
      {props.icon}
      <div className="card-title-text">
        <div className="card-title-main">{props.title}</div>
        {props.subtitle && <div className={Classes.TEXT_MUTED}>{props.subtitle}</div>}
      </div>
    </div>
  );
}

function PartThumb({ part }: { part: InventoryPart }) {
  if (part.thumbnailUrl) {
    return <img src={part.thumbnailUrl} className="item-thumbnail" alt="" />;
  }
  return <CategoryIcon title={part.category || part.name} />;
}

function CategoryThumb({ category }: { category: CategoryStats }) {
  if (category.thumbnailUrl) {
    return <img src={category.thumbnailUrl} className="item-thumbnail" alt="" />;
  }
  return <CategoryIcon title={category.category} />;
}

function CategoryIcon({ title }: { title: string }) {
  return <div className="category-icon">{(title || "?").slice(0, 1).toUpperCase()}</div>;
}

function StockTag({ part }: { part: InventoryPart }) {
  if (!isStockTracked(part)) {
    return <Tag minimal>untracked</Tag>;
  }

  const stock = Number(part.stock || 0);
  return (
    <Tag intent={stock > 0 ? Intent.SUCCESS : Intent.DANGER} minimal={stock > 0}>
      {stock} in stock
    </Tag>
  );
}

function GroupStockTag({ group }: { group: PartGroup }) {
  if (!group.tracked) {
    return <Tag minimal>untracked</Tag>;
  }

  return (
    <Tag intent={group.stock > 0 ? Intent.SUCCESS : Intent.DANGER} minimal={group.stock > 0}>
      {group.stock} in stock
    </Tag>
  );
}

function groupSubtitle(group: PartGroup) {
  const vendorText = group.vendors.slice(0, 3).join(", ");
  const moreText = group.vendors.length > 3 ? ` +${group.vendors.length - 3}` : "";
  const variantText = group.variantCount > 1 ? `${group.variantCount} options` : group.parts[0]?.subcategory;
  return [variantText, vendorText ? `${vendorText}${moreText}` : ""].filter(Boolean).join(" | ");
}

function ZeroState(props: { title: string; actionText?: string }) {
  return (
    <div className="inline-app-error-state">
      <H5>{props.title}</H5>
      {props.actionText && <p className={Classes.TEXT_MUTED}>{props.actionText}</p>}
    </div>
  );
}

function InsertDialog(props: {
  group?: PartGroup;
  targetType: TargetType;
  context: OnshapeContext;
  onClose: () => void;
  onState: (state: ServerState) => void;
}) {
  const [fasten, setFasten] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [selectedVendor, setSelectedVendor] = useState("");
  const [selectedPartId, setSelectedPartId] = useState("");
  const group = props.group;
  const parts = group?.parts ?? [];
  const vendorOptions = [...new Set(parts.map((item) => item.vendor).filter(Boolean))].sort();
  const vendorParts = selectedVendor ? parts.filter((item) => item.vendor === selectedVendor) : parts;
  const part = vendorParts.find((item) => item.id === selectedPartId) ?? vendorParts[0] ?? parts[0];

  useEffect(() => {
    setSelectedVendor("");
    setSelectedPartId("");
  }, [group?.id]);

  if (!group || !part) return null;

  const targetLabel = props.targetType === "assembly" ? "Insert" : "Derive";
  const stockTracked = isStockTracked(part);
  const actionText = stockTracked && part.stock <= 0 ? `${targetLabel} + Order` : targetLabel;

  async function handleInsert() {
    if (!part) return;
    setIsPending(true);
    try {
      const response = await apiPost<{ state: ServerState; insert: { dryRun?: boolean; reason?: string }; order?: OrderItem }>("/api/insert", {
        partId: part.id,
        targetType: props.targetType,
        targetContext: props.context,
        fasten
      });
      props.onState(response.state);
      if (response.order) {
        showToast(`${part.name} is out of stock and was added to Need To Order.`, Intent.WARNING);
      } else if (response.insert?.dryRun) {
        showToast(`Stock updated. CAD insert is in dry-run: ${response.insert.reason}`, Intent.PRIMARY);
      } else {
        showToast(`Successfully inserted ${part.name}.`, Intent.SUCCESS);
      }
      props.onClose();
    } catch (error) {
      showError(error);
    } finally {
      setIsPending(false);
    }
  }

  return (
    <Dialog isOpen title={group.name} onClose={props.onClose} className="insert-menu">
      <Card className="preview-image-card">
        <div className="preview-center">
          <PartThumb part={part} />
        </div>
      </Card>
      <DialogBody>
        {(vendorOptions.length > 1 || parts.length > 1) && (
          <div className="configuration-controls">
            {vendorOptions.length > 1 && (
              <FormGroup label="Vendor">
                <select
                  className="bp6-input config-select"
                  value={selectedVendor}
                  onChange={(event) => {
                    setSelectedVendor(event.currentTarget.value);
                    setSelectedPartId("");
                  }}
                >
                  <option value="">Any vendor</option>
                  {vendorOptions.map((vendor) => (
                    <option key={vendor} value={vendor}>
                      {vendor}
                    </option>
                  ))}
                </select>
              </FormGroup>
            )}
            {parts.length > 1 && (
              <FormGroup label={configurationLabel(group.category)}>
                <select
                  className="bp6-input config-select"
                  value={part.id}
                  onChange={(event) => setSelectedPartId(event.currentTarget.value)}
                >
                  {vendorParts.map((option) => (
                    <option key={option.id} value={option.id}>
                      {partOptionLabel(option, group.name)}
                    </option>
                  ))}
                </select>
              </FormGroup>
            )}
          </div>
        )}
        <div className="insert-detail-grid">
          <span className={Classes.TEXT_MUTED}>Category</span>
          <span>{part.category}</span>
          <span className={Classes.TEXT_MUTED}>Vendor</span>
          <span>{part.vendor || "Unknown"}</span>
          <span className={Classes.TEXT_MUTED}>Part #</span>
          <span>{part.partNumber || part.sku || "None"}</span>
          <span className={Classes.TEXT_MUTED}>Stock</span>
          <StockTag part={part} />
        </div>
        {part.description && <p className="insert-description">{part.description}</p>}
        {part.vendorUrl && (
          <Button
            icon="share"
            text="Open part page"
            variant={ButtonVariant.MINIMAL}
            onClick={() => window.open(part.vendorUrl, "_blank", "noopener,noreferrer")}
          />
        )}
      </DialogBody>
      <DialogFooter
        actions={
          <div className="insert-menu-actions">
            {props.targetType === "assembly" && (
              <Button
                text={fasten ? "Fasten on" : "Fasten off"}
                icon="link"
                variant={ButtonVariant.MINIMAL}
                active={fasten}
                onClick={() => setFasten(!fasten)}
              />
            )}
            <Button
              text={actionText}
              icon="plus"
              intent={Intent.SUCCESS}
              loading={isPending}
              onClick={handleInsert}
            />
          </div>
        }
      />
    </Dialog>
  );
}

function ImportDialog(props: {
  isOpen: boolean;
  csvText: string;
  sheetUrl: string;
  isBusy: boolean;
  setCsvText: (text: string) => void;
  setSheetUrl: (url: string) => void;
  setIsBusy: (busy: boolean) => void;
  onClose: () => void;
  onState: (state: ServerState) => void;
}) {
  async function syncTeamSheet() {
    if (!props.sheetUrl.trim()) {
      showToast("Paste the team Google Sheet URL first.", Intent.WARNING);
      return;
    }

    props.setIsBusy(true);
    try {
      const response = await apiPost<{ count: number; tabs: { name: string; gid: string; count: number }[]; state: ServerState }>("/api/team-sheet/sync", {
        url: props.sheetUrl.trim(),
        mode: "team-source"
      });
      props.onState(response.state);
      const tabText = response.tabs.length > 1 ? ` across ${response.tabs.length} tabs` : "";
      showToast(`Synced ${response.count} team inventory rows${tabText}.`, Intent.SUCCESS);
    } catch (error) {
      showError(error);
    } finally {
      props.setIsBusy(false);
    }
  }

  async function importCsv() {
    const inventory = csvToInventory(props.csvText);
    if (!inventory.length) {
      showToast("No usable rows found in that CSV.", Intent.WARNING);
      return;
    }
    props.setIsBusy(true);
    try {
      const response = await apiPost<{ state: ServerState }>("/api/inventory", {
        inventory,
        mode: "overlay",
        sourceName: "CSV import",
        sheetUrl: props.sheetUrl
      });
      props.onState(response.state);
      props.onClose();
      showToast("Inventory overlaid.", Intent.SUCCESS);
    } catch (error) {
      showError(error);
    } finally {
      props.setIsBusy(false);
    }
  }

  return (
    <Dialog isOpen={props.isOpen} title="6995Lib Inventory" onClose={props.onClose} className="settings-menu">
      <DialogBody>
        <FormGroup label="Team Google Sheet">
          <ControlGroup fill>
            <InputGroup
              fill
              value={props.sheetUrl}
              onValueChange={props.setSheetUrl}
              placeholder="https://docs.google.com/spreadsheets/d/..."
            />
            <Button text="Sync" icon="refresh" loading={props.isBusy} onClick={syncTeamSheet} />
          </ControlGroup>
        </FormGroup>
        <FormGroup label="CSV upload">
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              file.text().then((text) => {
                props.setCsvText(text);
                showToast(`${file.name} loaded.`, Intent.SUCCESS);
              });
            }}
          />
          {props.csvText && (
            <div className={Classes.TEXT_MUTED}>
              {Math.max(0, parseCsv(props.csvText).filter((row) => row.some((cell) => cell.trim())).length - 1)} rows ready
            </div>
          )}
        </FormGroup>
      </DialogBody>
      <DialogFooter
        actions={
          <Button text="Import CSV" icon="import" intent={Intent.SUCCESS} loading={props.isBusy} disabled={!props.csvText.trim()} onClick={importCsv} />
        }
      />
    </Dialog>
  );
}

function OrdersDialog(props: {
  isOpen: boolean;
  orders: OrderItem[];
  onClose: () => void;
  onState: (state: ServerState) => void;
}) {
  const [isSyncing, setIsSyncing] = useState(false);

  async function updateOrder(partId: string, delta: number) {
    const response = await apiPost<{ state: ServerState }>("/api/order", { partId, delta, reason: "manual" });
    props.onState(response.state);
  }

  async function resolveOrder(partId: string) {
    const response = await apiPost<{ state: ServerState }>("/api/order/resolve", { partId });
    props.onState(response.state);
  }

  async function syncOrderSheet() {
    setIsSyncing(true);
    try {
      const response = await apiPost<{ state: ServerState; orderSheet: { ok?: boolean; skipped?: boolean; reason?: string; count?: number } }>("/api/orders/sync", {});
      props.onState(response.state);
      if (response.orderSheet.ok) {
        showToast(`Updated Google Sheet with ${response.orderSheet.count || 0} order rows.`, Intent.SUCCESS);
      } else {
        showToast(response.orderSheet.reason || "Google Sheet sync is not configured.", Intent.WARNING);
      }
    } catch (error) {
      showError(error);
    } finally {
      setIsSyncing(false);
    }
  }

  return (
    <Dialog isOpen={props.isOpen} title="Need To Order" onClose={props.onClose} className="settings-menu">
      <DialogBody>
        {props.orders.length ? (
          <Menu>
            {props.orders.map((order) => (
              <MenuItem
                key={order.partId}
                icon="shopping-cart"
                text={`${order.name} x${order.needed}`}
                label={order.vendor || order.partNumber || order.sku}
              >
                {order.vendorUrl && (
                  <MenuItem
                    icon="share"
                    text="Open part page"
                    onClick={() => window.open(order.vendorUrl, "_blank", "noopener,noreferrer")}
                  />
                )}
                <MenuItem icon="minus" text="Need one less" onClick={() => updateOrder(order.partId, -1)} />
                <MenuItem icon="plus" text="Need one more" onClick={() => updateOrder(order.partId, 1)} />
                <MenuDivider />
                <MenuItem icon="tick" intent={Intent.SUCCESS} text="Marked ordered" onClick={() => resolveOrder(order.partId)} />
              </MenuItem>
            ))}
          </Menu>
        ) : (
          <ZeroState title="Nothing to order" />
        )}
      </DialogBody>
      <DialogFooter actions={<Button text="Update Google Sheet" icon="cloud-upload" loading={isSyncing} onClick={syncOrderSheet} />} />
    </Dialog>
  );
}

function OrderSummary(props: { orders: OrderItem[]; onOpen: () => void }) {
  if (!props.orders.length) {
    return <ZeroState title="No out-of-stock inserts yet" />;
  }

  return (
    <>
      {props.orders.slice(0, 4).map((order) => (
        <Card key={order.partId} className="item-card" interactive onClick={props.onOpen}>
          <CardTitle
            title={order.name}
            subtitle={[order.vendor, order.partNumber || order.sku].filter(Boolean).join(" | ")}
            icon={<Icon icon="shopping-cart" intent={Intent.WARNING} />}
          />
          <Tag intent={Intent.WARNING}>x{order.needed}</Tag>
        </Card>
      ))}
    </>
  );
}

function groupInventoryParts(parts: InventoryPart[]): PartGroup[] {
  const baseNames = configuredBaseNamesByCategory(parts);
  const groups = new Map<string, { name: string; category: string; parts: InventoryPart[] }>();

  for (const part of parts) {
    const category = part.category || "Uncategorized";
    const name = configurationGroupName(part, baseNames);
    const key = `${category}::${normalizeForMatch(name) || normalizeForMatch(part.id)}`;
    const current = groups.get(key) ?? { name, category, parts: [] };
    current.parts.push(part);
    groups.set(key, current);
  }

  return [...groups.values()]
    .map((group) => {
      const sortedParts = [...group.parts].sort(comparePartAvailability);
      const nonShellParts = sortedParts.filter((part) => !isCatalogConfigurationShell(part));
      const selectableParts = nonShellParts.length ? nonShellParts : sortedParts;
      const trackedParts = selectableParts.filter(isStockTracked);
      const stock = trackedParts.reduce((total, part) => total + Number(part.stock || 0), 0);
      const thumbnailPart = sortedParts.find((part) => part.thumbnailUrl) ?? selectableParts[0] ?? sortedParts[0];

      return {
        id: `${group.category}:${group.name}`,
        name: group.name,
        category: group.category,
        parts: selectableParts,
        thumbnailPart,
        vendors: [...new Set(selectableParts.map((part) => part.vendor).filter(Boolean))].sort(),
        stock,
        out: trackedParts.filter((part) => Number(part.stock || 0) <= 0).length,
        tracked: trackedParts.length > 0,
        variantCount: selectableParts.length
      };
    })
    .sort(compareGroupAvailability);
}

function configuredBaseNamesByCategory(parts: InventoryPart[]) {
  const names = new Map<string, string[]>();
  for (const part of parts) {
    if (!isConfiguredCatalogPart(part)) continue;
    const category = part.category || "Uncategorized";
    const current = names.get(category) ?? [];
    current.push(part.name);
    names.set(category, current);
  }

  for (const [category, categoryNames] of names) {
    names.set(category, [...new Set(categoryNames)].sort((a, b) => b.length - a.length));
  }

  return names;
}

function configurationGroupName(part: InventoryPart, baseNames: Map<string, string[]>) {
  if (isConfiguredCatalogPart(part)) return part.name;

  const categoryNames = baseNames.get(part.category || "Uncategorized") ?? [];
  const nameMatch = categoryNames.find((name) => normalizeForMatch(part.name).startsWith(normalizeForMatch(name)));
  if (nameMatch) return nameMatch;

  const tags = part.tags || [];
  const tagMatch = categoryNames.find((name) => tags.some((tag) => normalizeForMatch(tag) === normalizeForMatch(name)));
  return tagMatch || part.name;
}

function isConfiguredCatalogPart(part: InventoryPart) {
  return part.sourceLibrary === "FRCDesignLib" && (part.tags || []).some((tag) => normalizeForMatch(tag) === "configured");
}

function isCatalogConfigurationShell(part: InventoryPart) {
  return isConfiguredCatalogPart(part) && !part.partNumber && !part.sku && Number(part.stock || 0) <= 0;
}

function normalizeForMatch(value: string) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function compareGroupAvailability(a: PartGroup, b: PartGroup) {
  const rankDifference = groupAvailabilityRank(a) - groupAvailabilityRank(b);
  if (rankDifference !== 0) return rankDifference;
  return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
}

function groupAvailabilityRank(group: PartGroup) {
  if (!group.tracked) return 1;
  return group.stock > 0 ? 0 : 2;
}

function configurationLabel(category: string) {
  const text = category.toLowerCase();
  if (text.includes("bearing") || text.includes("bushing")) return "Dimensions";
  if (text.includes("gear") || text.includes("pulley") || text.includes("sprocket")) return "Size";
  if (text.includes("wheel")) return "Wheel";
  if (text.includes("fastener") || text.includes("spacer") || text.includes("shaft")) return "Size";
  if (text.includes("motor") || text.includes("servo") || text.includes("control")) return "Model";
  return "Configuration";
}

function partOptionLabel(part: InventoryPart, groupName: string) {
  const basePattern = new RegExp(`^${escapeRegExp(groupName)}\\s*[-:|]?\\s*`, "i");
  const name = part.name.replace(basePattern, "").trim();
  const label = name || part.onshapeConfiguration || part.partNumber || part.sku || "Default";
  const stock = isStockTracked(part) ? ` (${Number(part.stock || 0)} in stock)` : "";
  return `${label}${stock}`;
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function categoryStats(parts: InventoryPart[]): CategoryStats[] {
  const stats = new Map<string, CategoryStats>();
  for (const part of parts) {
    const category = part.category || "Uncategorized";
    const current = stats.get(category) ?? { category, count: 0, stock: 0, out: 0, thumbnailUrl: "" };
    current.count += 1;
    if (isStockTracked(part)) {
      current.stock += Number(part.stock || 0);
      if (Number(part.stock || 0) <= 0) current.out += 1;
    }
    if (!current.thumbnailUrl) current.thumbnailUrl = part.categoryThumbnailUrl || part.thumbnailUrl || "";
    stats.set(category, current);
  }
  return [...stats.values()].sort((a, b) => a.category.localeCompare(b.category));
}

function isStockTracked(part: InventoryPart) {
  const text = [part.category, part.sourceDocumentName, part.name, part.tags?.join(" ")]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return !text.includes("krayoncad") && !text.includes("krayon cad");
}

function availabilityRank(part: InventoryPart) {
  if (!isStockTracked(part)) return 1;
  return Number(part.stock || 0) > 0 ? 0 : 2;
}

function comparePartAvailability(a: InventoryPart, b: InventoryPart) {
  const rankDifference = availabilityRank(a) - availabilityRank(b);
  if (rankDifference !== 0) return rankDifference;
  return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
}

function getDefaultTargetType(): TargetType {
  const params = new URLSearchParams(window.location.search);
  return normalizeElementType(params.get("elementType"));
}

function normalizeElementType(value: string | null): TargetType {
  const normalized = String(value || "").replace(/[^a-z]/gi, "").toLowerCase();
  return normalized === "partstudio" ? "partstudio" : "assembly";
}

function parseOnshapeContext(): OnshapeContext {
  const params = new URLSearchParams(window.location.search);
  return {
    documentId: params.get("documentId") || "",
    workspaceId: params.get("workspaceId") || "",
    workspaceOrVersion: params.get("workspaceOrVersion") || params.get("instanceType") || "",
    workspaceOrVersionId: params.get("workspaceOrVersionId") || params.get("instanceId") || params.get("workspaceId") || "",
    elementId: params.get("tabElementId") || params.get("elementId") || "",
    server: params.get("server") || "https://cad.onshape.com",
    configuration: params.get("configuration") || ""
  };
}

function sendOnshapeInit(context: OnshapeContext) {
  if (window.parent === window || !context.documentId || !context.elementId) return;
  window.parent.postMessage(
    {
      documentId: context.documentId,
      workspaceId: context.workspaceOrVersionId || context.workspaceId,
      elementId: context.elementId,
      messageName: "applicationInit"
    },
    "*"
  );
}

async function loadState(): Promise<ServerState> {
  const response = await apiGet<{ state: ServerState }>("/api/state");
  return response.state;
}

async function apiGet<T>(path: string): Promise<T> {
  const response = await fetch(path, { headers: { Accept: "application/json" } });
  return handleApiResponse<T>(response);
}

async function apiPost<T>(path: string, body: object): Promise<T> {
  const response = await fetch(path, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });
  return handleApiResponse<T>(response);
}

async function handleApiResponse<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.ok === false) {
    const message = [data.error || `Request failed with ${response.status}`, apiDetailMessage(data.details)]
      .filter(Boolean)
      .join(": ");
    throw new Error(message);
  }
  return data;
}

function apiDetailMessage(details: unknown) {
  if (!details) return "";
  if (typeof details === "string") return details;

  if (typeof details === "object") {
    const response = "response" in details ? (details as { response?: unknown }).response : details;
    if (typeof response === "string") return response;
    if (response && typeof response === "object") {
      const message = (response as { message?: unknown; error?: unknown; moreInfo?: unknown }).message;
      if (typeof message === "string") return message;
      const error = (response as { error?: unknown }).error;
      if (typeof error === "string") return error;
      const moreInfo = (response as { moreInfo?: unknown }).moreInfo;
      if (Array.isArray(moreInfo) && moreInfo.length) return moreInfo.map(String).join(" ");
    }

    try {
      return JSON.stringify(response);
    } catch {
      return "";
    }
  }

  return "";
}

function csvToInventory(csvText: string): Partial<InventoryPart>[] {
  const rows = parseCsv(csvText);
  if (rows.length < 2) return [];
  const headers = rows[0].map(normalizeHeader);
  return rows
    .slice(1)
    .filter((row) => row.some((cell) => String(cell || "").trim()))
    .map((row, index) => {
      const record: Record<string, string> = {};
      headers.forEach((header, columnIndex) => {
        record[header] = row[columnIndex] || "";
      });
      return normalizeCsvPart(record, index);
    })
    .filter((part) => part.name);
}

function normalizeCsvPart(row: Record<string, string>, index: number): Partial<InventoryPart> {
  const get = (field: string) => {
    for (const alias of fieldAliases[field] || [field]) {
      if (row[alias] !== undefined && String(row[alias]).trim() !== "") return String(row[alias]).trim();
    }
    return "";
  };

  const configurationGroup = get("configurationGroup");
  const variantName = get("variantName");
  const name = getDirectCsvName(row) || inferCsvName(row, index);
  const partNumber = get("partNumber");
  const sku = get("sku");
  const category = row.category?.trim() || row.group?.trim() || get("category") || "Uncategorized";
  return {
    id: get("id") || slugify(partNumber || sku || name || `part-${index + 1}`),
    name: name || partNumber || sku,
    category,
    subcategory: get("subcategory"),
    sku,
    partNumber,
    description: get("description"),
    stock: toInt(get("stock"), 0),
    unit: get("unit") || "ea",
    minimumStock: toInt(get("minimumStock"), 0),
    vendor: get("vendor"),
    vendorUrl: get("vendorUrl"),
    categoryThumbnailUrl: get("categoryThumbnailUrl"),
    thumbnailUrl: get("thumbnailUrl"),
    tags: [configurationGroup, get("tags")]
      .filter(Boolean)
      .join(";")
      .split(/[;,]/)
      .map((tag) => tag.trim())
      .filter(Boolean),
    onshapeDocumentId: get("onshapeDocumentId"),
    onshapeVersionId: get("onshapeVersionId"),
    onshapeMicroversionId: get("onshapeMicroversionId"),
    onshapeWorkspaceId: get("onshapeWorkspaceId"),
    onshapeInstanceType: get("onshapeInstanceType"),
    onshapeElementId: get("onshapeElementId"),
    onshapePartId: get("onshapePartId"),
    onshapeConfiguration: get("onshapeConfiguration") || variantName,
    onshapeIsAssembly: ["1", "true", "yes"].includes(get("onshapeIsAssembly").toLowerCase()),
    onshapeWholePartStudio: ["1", "true", "yes"].includes(get("onshapeWholePartStudio").toLowerCase()),
    onshapeFeatureJson: get("onshapeFeatureJson")
  };
}

const genericNameSkipHeaders = new Set([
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

function inferCsvName(row: Record<string, string>, index: number) {
  const configurationGroup = getCsvAliasedValue(row, "configurationGroup");
  const variantName = getCsvAliasedValue(row, "variantName");
  if (configurationGroup && variantName) return `${configurationGroup} - ${variantName}`;
  if (variantName) return variantName;

  const parts = Object.entries(row)
    .filter(([header, value]) => value.trim() && !genericNameSkipHeaders.has(header))
    .map(([, value]) => value.trim())
    .slice(0, 5);

  return parts.join(" - ") || `Inventory item ${index + 1}`;
}

function getDirectCsvName(row: Record<string, string>) {
  for (const header of ["name", "part", "title", "item", "partname", "product"]) {
    if (row[header]?.trim()) return row[header].trim();
  }
  return "";
}

function getCsvAliasedValue(row: Record<string, string>, field: string) {
  for (const alias of fieldAliases[field] || [field]) {
    if (row[alias]?.trim()) return row[alias].trim();
  }
  return "";
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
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

function normalizeHeader(value: string) {
  return String(value || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

function toInt(value: string, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.floor(parsed)) : fallback;
}

function slugify(value: string) {
  return String(value || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function showToast(message: string, intent: Intent = Intent.PRIMARY) {
  toaster.show({ message, intent, timeout: 3500 });
}

function showError(error: unknown) {
  showToast(error instanceof Error ? error.message : "Unexpected error.", Intent.DANGER);
}

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BlueprintProvider
      portalClassName="bp6-dark"
      portalContainer={document.getElementById("root")!}
    >
      <App />
    </BlueprintProvider>
  </React.StrictMode>
);
