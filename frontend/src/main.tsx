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
  Tag,
  TextArea
} from "@blueprintjs/core";

import frcDesignBook from "/frc-design-book.svg";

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
  const [selectedPart, setSelectedPart] = useState<InventoryPart | undefined>();
  const [targetType, setTargetType] = useState<TargetType>(getDefaultTargetType());
  const [favorites, setFavorites] = useState<string[]>(loadFavorites);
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

  const filteredParts = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return state.inventory.filter((part) => {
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
    });
  }, [state.inventory, searchQuery, selectedCategory, vendorFilters]);

  const favoriteParts = useMemo(
    () =>
      favorites
        .map((id) => state.inventory.find((part) => part.id === id))
        .filter((part): part is InventoryPart => Boolean(part)),
    [favorites, state.inventory]
  );

  useEffect(() => {
    loadState().then(setState).catch(showError);
    sendOnshapeInit(context);
  }, [context]);

  useEffect(() => {
    localStorage.setItem("6995lib-favorites", JSON.stringify(favorites));
  }, [favorites]);

  const toggleFavorite = (partId: string) => {
    setFavorites((current) =>
      current.includes(partId) ? current.filter((id) => id !== partId) : [partId, ...current]
    );
  };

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
        targetType={targetType}
        setTargetType={setTargetType}
      />
      <Collapse isOpen={showVendorFilters} className="vendor-filter-collapse">
        <VendorFilters
          vendors={vendors}
          selected={vendorFilters}
          onChange={setVendorFilters}
        />
      </Collapse>
      <main className="app-content app-dark-background">
        <ListContainer icon={<HeartIcon />} title="Favorites" isOpen>
          {favoriteParts.length ? (
            favoriteParts.map((part) => (
              <ElementCard
                key={part.id}
                part={part}
                isFavorite
                onFavorite={toggleFavorite}
                onOpen={setSelectedPart}
              />
            ))
          ) : (
            <ZeroState title="No favorites yet" />
          )}
        </ListContainer>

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
              parts={filteredParts}
              favorites={favorites}
              onFavorite={toggleFavorite}
              onOpen={setSelectedPart}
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
        part={selectedPart}
        targetType={targetType}
        context={context}
        isFavorite={selectedPart ? favorites.includes(selectedPart.id) : false}
        onFavorite={toggleFavorite}
        onClose={() => setSelectedPart(undefined)}
        onState={setState}
      />

      <ImportDialog
        isOpen={importOpen}
        csvText={csvText}
        sheetUrl={sheetUrl || state.settings.teamSheetUrl || state.settings.sheetUrl}
        teamSheetTabs={state.settings.teamSheetTabs}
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
  targetType: TargetType;
  setTargetType: (target: TargetType) => void;
}) {
  return (
    <Navbar className="app-navbar">
      <NavbarGroup>
        <a href="https://frcdesign.org" target="_blank" rel="noreferrer">
          <img src={frcDesignBook} alt="FRCDesign.org" className="frc-design-icon" />
        </a>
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
          text={props.targetType === "assembly" ? "Assembly" : "Part Studio"}
          icon={props.targetType === "assembly" ? "cube" : "layers"}
          aria-label="Toggle insert target"
          variant={ButtonVariant.MINIMAL}
          onClick={() =>
            props.setTargetType(props.targetType === "assembly" ? "partstudio" : "assembly")
          }
        />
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
        <div className="section-right">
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
            subtitle={`${category.count} parts | ${category.stock} on hand`}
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
  parts: InventoryPart[];
  favorites: string[];
  onFavorite: (partId: string) => void;
  onOpen: (part: InventoryPart) => void;
}) {
  if (!props.parts.length) {
    return <ZeroState title="No matching parts" />;
  }

  return (
    <>
      {props.parts.map((part) => (
        <ElementCard
          key={part.id}
          part={part}
          isFavorite={props.favorites.includes(part.id)}
          onFavorite={props.onFavorite}
          onOpen={props.onOpen}
        />
      ))}
    </>
  );
}

function ElementCard(props: {
  part: InventoryPart;
  isFavorite: boolean;
  onFavorite: (partId: string) => void;
  onOpen: (part: InventoryPart) => void;
}) {
  const isOut = props.part.stock <= 0;

  return (
    <Card
      className={`item-card element-card ${isOut ? "out-of-stock" : ""}`}
      interactive
      onClick={() => props.onOpen(props.part)}
    >
      <CardTitle
        title={props.part.name}
        subtitle={[props.part.subcategory, props.part.vendor].filter(Boolean).join(" | ")}
        icon={<PartThumb part={props.part} />}
      />
      <div className="item-card-right-content">
        <StockTag stock={props.part.stock} />
        <Button
          icon={props.isFavorite ? "heart" : "heart-broken"}
          aria-label={props.isFavorite ? "Remove favorite" : "Add favorite"}
          intent={props.isFavorite ? Intent.DANGER : Intent.NONE}
          variant={ButtonVariant.MINIMAL}
          onClick={(event) => {
            event.stopPropagation();
            props.onFavorite(props.part.id);
          }}
        />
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

function StockTag({ stock }: { stock: number }) {
  return (
    <Tag intent={stock > 0 ? Intent.SUCCESS : Intent.DANGER} minimal={stock > 0}>
      {stock} in stock
    </Tag>
  );
}

function HeartIcon() {
  return <Icon icon="heart" intent={Intent.DANGER} />;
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
  part?: InventoryPart;
  targetType: TargetType;
  context: OnshapeContext;
  isFavorite: boolean;
  onFavorite: (partId: string) => void;
  onClose: () => void;
  onState: (state: ServerState) => void;
}) {
  const [fasten, setFasten] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const part = props.part;
  if (!part) return null;

  const targetLabel = props.targetType === "assembly" ? "Insert" : "Derive";
  const actionText = part.stock <= 0 ? `${targetLabel} + Order` : targetLabel;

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
    <Dialog isOpen title={part.name} onClose={props.onClose} className="insert-menu">
      <Card className="preview-image-card">
        <div className="preview-center">
          <PartThumb part={part} />
        </div>
      </Card>
      <DialogBody>
        <div className="insert-detail-grid">
          <span className={Classes.TEXT_MUTED}>Category</span>
          <span>{part.category}</span>
          <span className={Classes.TEXT_MUTED}>Vendor</span>
          <span>{part.vendor || "Unknown"}</span>
          <span className={Classes.TEXT_MUTED}>Part #</span>
          <span>{part.partNumber || part.sku || "None"}</span>
          <span className={Classes.TEXT_MUTED}>Stock</span>
          <StockTag stock={part.stock} />
        </div>
        {part.description && <p className="insert-description">{part.description}</p>}
        {part.vendorUrl && (
          <Button
            icon="share"
            text="Open vendor"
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
      >
        <Button
          icon={props.isFavorite ? "heart" : "heart-broken"}
          text={props.isFavorite ? "Favorite" : "Favorite"}
          variant={ButtonVariant.MINIMAL}
          intent={props.isFavorite ? Intent.DANGER : Intent.NONE}
          onClick={() => props.onFavorite(part.id)}
        />
      </DialogFooter>
    </Dialog>
  );
}

function ImportDialog(props: {
  isOpen: boolean;
  csvText: string;
  sheetUrl: string;
  teamSheetTabs: { name: string; gid: string; count: number }[];
  isBusy: boolean;
  setCsvText: (text: string) => void;
  setSheetUrl: (url: string) => void;
  setIsBusy: (busy: boolean) => void;
  onClose: () => void;
  onState: (state: ServerState) => void;
}) {
  const [catalogUrl, setCatalogUrl] = useState("");
  const [catalogJson, setCatalogJson] = useState("");
  const [teamSheetTabs, setTeamSheetTabs] = useState("");

  useEffect(() => {
    if (!props.isOpen || teamSheetTabs || !props.teamSheetTabs.length) return;
    setTeamSheetTabs(props.teamSheetTabs.map((tab) => `${tab.name}=${tab.gid}`).join("\n"));
  }, [props.isOpen, props.teamSheetTabs, teamSheetTabs]);

  async function syncCatalog() {
    props.setIsBusy(true);
    try {
      const response = await apiPost<{ count: number; state: ServerState }>("/api/catalog/frcdesignlib/sync", {
        url: catalogUrl.trim()
      });
      props.onState(response.state);
      showToast(`Synced ${response.count} FRCDesignLib parts.`, Intent.SUCCESS);
    } catch (error) {
      showError(error);
    } finally {
      props.setIsBusy(false);
    }
  }

  async function importCatalogJson() {
    if (!catalogJson.trim()) {
      showToast("Paste FRCDesignLib JSON first.", Intent.WARNING);
      return;
    }

    props.setIsBusy(true);
    try {
      const payload = JSON.parse(catalogJson);
      const response = await apiPost<{ count: number; state: ServerState }>("/api/catalog/frcdesignlib", payload);
      props.onState(response.state);
      setCatalogJson("");
      showToast(`Imported ${response.count} FRCDesignLib parts.`, Intent.SUCCESS);
    } catch (error) {
      showError(error);
    } finally {
      props.setIsBusy(false);
    }
  }

  async function loadCatalogCache() {
    props.setIsBusy(true);
    try {
      const response = await apiPost<{ count: number; state: ServerState }>("/api/catalog/load-cache", {});
      props.onState(response.state);
      showToast(`Loaded ${response.count} cached FRCDesignLib parts.`, Intent.SUCCESS);
    } catch (error) {
      showError(error);
    } finally {
      props.setIsBusy(false);
    }
  }

  async function syncTeamSheet() {
    if (!props.sheetUrl.trim()) {
      showToast("Paste the team Google Sheet URL first.", Intent.WARNING);
      return;
    }

    props.setIsBusy(true);
    try {
      const response = await apiPost<{ count: number; tabs: { name: string; gid: string; count: number }[]; state: ServerState }>("/api/team-sheet/sync", {
        url: props.sheetUrl.trim(),
        tabs: teamSheetTabs,
        mode: "team-source"
      });
      props.onState(response.state);
      setTeamSheetTabs(response.tabs.map((tab) => `${tab.name}=${tab.gid}`).join("\n"));
      showToast(`Synced ${response.count} team inventory rows.`, Intent.SUCCESS);
    } catch (error) {
      showError(error);
    } finally {
      props.setIsBusy(false);
    }
  }

  async function fetchSheet() {
    if (!props.sheetUrl.trim()) {
      showToast("Paste a published CSV URL first.", Intent.WARNING);
      return;
    }
    props.setIsBusy(true);
    try {
      const response = await apiPost<{ csvText: string }>("/api/sheet", { url: props.sheetUrl.trim() });
      props.setCsvText(response.csvText);
      showToast("Sheet fetched. Review and import when ready.", Intent.SUCCESS);
    } catch (error) {
      showError(error);
    } finally {
      props.setIsBusy(false);
    }
  }

  async function loadSample() {
    const response = await fetch("/sample-inventory.csv");
    props.setCsvText(await response.text());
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
        sourceName: props.sheetUrl ? "Google Sheet" : "CSV import",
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
        <FormGroup label="FRCDesignLib catalog URL">
          <ControlGroup fill>
            <InputGroup
              fill
              value={catalogUrl}
              onValueChange={setCatalogUrl}
              placeholder="https://.../api/library/frc-design-lib"
            />
            <Button text="Sync" icon="cloud-download" loading={props.isBusy} onClick={syncCatalog} />
            <Button text="Cache" icon="database" loading={props.isBusy} onClick={loadCatalogCache} />
          </ControlGroup>
        </FormGroup>
        <FormGroup label="FRCDesignLib JSON">
          <input
            type="file"
            accept=".json,application/json"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              file.text().then(setCatalogJson);
            }}
          />
          <TextArea
            fill
            className="catalog-preview"
            value={catalogJson}
            onChange={(event) => setCatalogJson(event.target.value)}
            placeholder='{"documentOrder":[],"documents":{},"elements":{}}'
          />
        </FormGroup>
        <FormGroup label="Team Google Sheet">
          <ControlGroup fill>
            <InputGroup
              fill
              value={props.sheetUrl}
              onValueChange={props.setSheetUrl}
              placeholder="https://docs.google.com/spreadsheets/d/.../edit?gid=..."
            />
            <Button text="Sync team sheet" icon="refresh" loading={props.isBusy} onClick={syncTeamSheet} />
            <Button text="Fetch" loading={props.isBusy} onClick={fetchSheet} />
          </ControlGroup>
        </FormGroup>
        <FormGroup label="Sheet tabs">
          <TextArea
            fill
            className="catalog-preview"
            value={teamSheetTabs}
            onChange={(event) => setTeamSheetTabs(event.target.value)}
            placeholder={"Wheels=1070467390\nBelts=123456789"}
          />
        </FormGroup>
        <FormGroup label="CSV file">
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              file.text().then(props.setCsvText);
            }}
          />
        </FormGroup>
        <FormGroup label="CSV preview">
          <TextArea
            fill
            className="csv-preview"
            value={props.csvText}
            onChange={(event) => props.setCsvText(event.target.value)}
            placeholder="id,name,category,stock,vendorUrl,onshapeDocumentId,onshapeVersionId,onshapeElementId,onshapePartId"
          />
        </FormGroup>
      </DialogBody>
      <DialogFooter
        actions={
          <>
            <Button text="Load sample" icon="document-open" onClick={loadSample} />
            <Button text="Import catalog" icon="manual" loading={props.isBusy} onClick={importCatalogJson} />
            <Button text="Import" icon="import" intent={Intent.SUCCESS} loading={props.isBusy} onClick={importCsv} />
          </>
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
  async function updateOrder(partId: string, delta: number) {
    const response = await apiPost<{ state: ServerState }>("/api/order", { partId, delta, reason: "manual" });
    props.onState(response.state);
  }

  async function resolveOrder(partId: string) {
    const response = await apiPost<{ state: ServerState }>("/api/order/resolve", { partId });
    props.onState(response.state);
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
                    text="Open vendor"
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
      <DialogFooter actions={<Button text="Export CSV" icon="export" onClick={() => exportOrders(props.orders)} />} />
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

function categoryStats(parts: InventoryPart[]): CategoryStats[] {
  const stats = new Map<string, CategoryStats>();
  for (const part of parts) {
    const category = part.category || "Uncategorized";
    const current = stats.get(category) ?? { category, count: 0, stock: 0, out: 0, thumbnailUrl: "" };
    current.count += 1;
    current.stock += Number(part.stock || 0);
    if (Number(part.stock || 0) <= 0) current.out += 1;
    if (!current.thumbnailUrl) current.thumbnailUrl = part.categoryThumbnailUrl || part.thumbnailUrl || "";
    stats.set(category, current);
  }
  return [...stats.values()].sort((a, b) => a.category.localeCompare(b.category));
}

function getDefaultTargetType(): TargetType {
  const params = new URLSearchParams(window.location.search);
  return params.get("elementType") === "PARTSTUDIO" ? "partstudio" : "assembly";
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

function loadFavorites(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem("6995lib-favorites") || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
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
    throw new Error(data.error || `Request failed with ${response.status}`);
  }
  return data;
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

  const name = getDirectCsvName(row) || inferCsvName(row, index);
  const partNumber = get("partNumber");
  const sku = get("sku");
  return {
    id: get("id") || slugify(partNumber || sku || name || `part-${index + 1}`),
    name: name || partNumber || sku,
    category: get("category") || "Uncategorized",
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
    tags: get("tags").split(/[;,]/).map((tag) => tag.trim()).filter(Boolean),
    onshapeDocumentId: get("onshapeDocumentId"),
    onshapeVersionId: get("onshapeVersionId"),
    onshapeMicroversionId: get("onshapeMicroversionId"),
    onshapeWorkspaceId: get("onshapeWorkspaceId"),
    onshapeInstanceType: get("onshapeInstanceType"),
    onshapeElementId: get("onshapeElementId"),
    onshapePartId: get("onshapePartId"),
    onshapeConfiguration: get("onshapeConfiguration"),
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
  "type",
  "group",
  "tags",
  "keywords"
]);

function inferCsvName(row: Record<string, string>, index: number) {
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

function exportOrders(orders: OrderItem[]) {
  if (!orders.length) {
    showToast("Order list is empty.", Intent.WARNING);
    return;
  }
  const headers = ["name", "needed", "vendor", "vendorUrl", "partNumber", "sku", "category"];
  const rows = [headers, ...orders.map((order) => headers.map((key) => String(order[key as keyof OrderItem] || "")))];
  const csv = rows.map((row) => row.map(csvEscape).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "6995lib-order-list.csv";
  anchor.click();
  URL.revokeObjectURL(url);
}

function csvEscape(value: string) {
  return /[",\n\r]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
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
