"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { apiFetch, authHeaders, authHeadersForUpload, uploadsUrl } from "@/lib/api";
import { ProductCoverImage } from "@/components/ProductCoverImage";
import { WriteOnly } from "@/components/dashboard/WriteOnly";
import { useAdminAccess } from "@/contexts/AdminAccessContext";
import {
  CAR_WASH_PRODUCT_CATEGORY,
  DEFAULT_PRODUCT_CATEGORY,
  PRODUCT_CATEGORIES,
  productCategoriesForShopType,
  type ProductCategoryValue,
} from "@/lib/productCategories";

const MAX_PHOTOS = 3;
const PAGE_SIZE = 8;

type ProductVariant = { id?: string; name: string; price: number };
type ProductOption = { id?: string; name: string; price?: number; imageUrl?: string | null };
type ProductOptionGroup = {
  id?: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  imageUrl?: string | null;
  options: ProductOption[];
};
type SaleType = "unique" | "variants" | "combo";
type ComboGroupForm = {
  name: string;
  minSelect: number;
  maxSelect: number;
  imageUrl: string;
  options: { name: string; imageUrl: string; price: string }[];
};

type Product = {
  id: string;
  name: string;
  description: string | null;
  price: string | number;
  variants?: ProductVariant[];
  optionGroups?: ProductOptionGroup[];
  imageUrls: string[];
  hasPromotion: boolean;
  discount: number;
  isActive: boolean;
  category?: string;
  createdAt?: string;
  quantitySold?: number;
  shopId?: string;
  shop: { id?: string; name: string; type?: string };
};

type Shop = { id: string; name: string; type?: string };

type CategoryFilter =
  | "all"
  | "bebidas"
  | "alcohol"
  | "comidas"
  | "postres"
  | "medicamentos"
  | "autolavado";
type SortKey = "recent" | "name" | "price_asc" | "price_desc" | "sold";
type ViewMode = "grid" | "list";

const CATEGORY_TABS: { id: CategoryFilter; label: string; icon: string }[] = [
  { id: "all", label: "Todos", icon: "▦" },
  { id: "bebidas", label: "Bebidas", icon: "🥤" },
  { id: "alcohol", label: "Alcohol", icon: "🍾" },
  { id: "comidas", label: "Comidas", icon: "🍽" },
  { id: "postres", label: "Postres", icon: "🍰" },
  { id: "medicamentos", label: "Medicamentos", icon: "💊" },
  { id: "autolavado", label: "Autolavado", icon: "🚗" },
];

function isCarWashShop(shop: { type?: string } | null | undefined) {
  return shop?.type === "CAR_WASH";
}

function isRestaurantShop(shop: { type?: string } | null | undefined) {
  return shop?.type === "RESTAURANT";
}

const DEFAULT_VARIANT_NAME = "Única";

function isUnicaName(name: string | undefined | null): boolean {
  const n = (name ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}+/gu, "");
  return n === "unica";
}

function productVariants(p: Product): ProductVariant[] {
  return Array.isArray(p.variants) ? p.variants : [];
}

function defaultComboGroups(): ComboGroupForm[] {
  return [
    { name: "Guiso", minSelect: 1, maxSelect: 1, imageUrl: "", options: [{ name: "", imageUrl: "", price: "0" }, { name: "", imageUrl: "", price: "0" }] },
    { name: "Guarnición", minSelect: 2, maxSelect: 2, imageUrl: "", options: [{ name: "", imageUrl: "", price: "0" }, { name: "", imageUrl: "", price: "0" }] },
  ];
}

function optionGroupsFromForm(groups: ComboGroupForm[]): { name: string; minSelect: number; maxSelect: number; imageUrl: string | null; options: { name: string; price: number; imageUrl: string | null }[] }[] | string {
  if (groups.length === 0) return "Agrega al menos un grupo.";
  const names = new Set<string>();
  const out: { name: string; minSelect: number; maxSelect: number; imageUrl: string | null; options: { name: string; price: number; imageUrl: string | null }[] }[] = [];
  for (const group of groups) {
    const name = group.name.trim();
    if (!name) return "Cada grupo necesita un nombre.";
    const key = name.toLowerCase();
    if (names.has(key)) return "No repitas el nombre de un grupo.";
    names.add(key);
    if (group.minSelect < 1 || group.maxSelect < group.minSelect) {
      return `En "${name}" el máximo debe ser al menos el mínimo.`;
    }
    const options: { name: string; price: number; imageUrl: string | null }[] = [];
    const seen = new Set<string>();
    for (const option of group.options) {
      const optionName = option.name.trim();
      if (!optionName) continue;
      const optionKey = optionName.toLowerCase();
      if (seen.has(optionKey)) return `No repitas "${optionName}" en ${name}.`;
      seen.add(optionKey);
      const rawPrice = (option.price ?? "").trim().replace(",", ".");
      const price = rawPrice === "" ? 0 : Number(rawPrice);
      if (!Number.isFinite(price) || price < 0) {
        return `El extra de "${optionName}" no es válido.`;
      }
      options.push({
        name: optionName,
        price,
        imageUrl: (option.imageUrl ?? "").trim() || null,
      });
    }
    if (options.length < group.maxSelect) {
      return `"${name}" pide elegir ${group.maxSelect} y tiene menos opciones.`;
    }
    out.push({
      name,
      minSelect: group.minSelect,
      maxSelect: group.maxSelect,
      imageUrl: (group.imageUrl ?? "").trim() || null,
      options,
    });
  }
  return out;
}

function variantsFromForm(form: {
  saleType: SaleType;
  price: string;
  variantRows: { name: string; price: string }[];
}): { name: string; price: number }[] {
  if (form.saleType === "unique" || form.saleType === "combo") {
    const price = Number(form.price);
    if (!Number.isFinite(price) || price < 0) return [];
    return [{ name: DEFAULT_VARIANT_NAME, price }];
  }
  const rows: { name: string; price: number }[] = [];
  for (const row of form.variantRows) {
    const name = row.name.trim();
    const price = Number(row.price);
    if (!name || !Number.isFinite(price) || price < 0) continue;
    rows.push({ name, price });
  }
  return rows;
}

function categoryForShop(shop: Shop | undefined): ProductCategoryValue {
  return isCarWashShop(shop) ? CAR_WASH_PRODUCT_CATEGORY : DEFAULT_PRODUCT_CATEGORY;
}

function formatMoney(n: number) {
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    minimumFractionDigits: 2,
  }).format(n);
}

function getDiscountedPrice(price: string | number, discount: number) {
  const amount = Number(price) || 0;
  const safeDiscount = Math.min(100, Math.max(0, Number(discount) || 0));
  return amount * (1 - safeDiscount / 100);
}

function IconSearch({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
      />
    </svg>
  );
}

function IconPlus({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
    </svg>
  );
}

function IconGrid({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z"
      />
    </svg>
  );
}

function IconList({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
    </svg>
  );
}

function IconCart({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M3 3h2l.4 2M7 13h10l3-8H6.4M7 13L5.4 5M7 13l-2.3 2.3c-.4.4-.1 1.1.4 1.1H19M10 20a1 1 0 11-2 0 1 1 0 012 0zm9 0a1 1 0 11-2 0 1 1 0 012 0z"
      />
    </svg>
  );
}

function ProductCard({
  product: p,
  viewMode,
  onClick,
  onToggleActive,
  togglingActive,
}: {
  product: Product;
  viewMode: ViewMode;
  onClick: () => void;
  onToggleActive: (active: boolean) => void;
  togglingActive: boolean;
}) {
  const { canWrite } = useAdminAccess();
  const variants = productVariants(p);
  const hasMultiple = variants.length > 1;
  const comboGroups = Array.isArray(p.optionGroups) ? p.optionGroups : [];
  const comboSummary = comboGroups
    .map((group) =>
      group.minSelect === group.maxSelect
        ? `${group.name} (${group.minSelect})`
        : `${group.name} (${group.minSelect}-${group.maxSelect})`
    )
    .join(" · ");
  const originalPrice = Number(p.price) || 0;
  const displayPrice =
    p.hasPromotion && p.discount > 0
      ? getDiscountedPrice(p.price, p.discount)
      : originalPrice;
  const description = p.description?.trim() ?? "";

  function variantUnit(price: number) {
    return p.hasPromotion && p.discount > 0 ? getDiscountedPrice(price, p.discount) : price;
  }

  const imageBlock = (
    <div
      className={`relative bg-dobby-pure-fog overflow-hidden shrink-0 ${
        viewMode === "grid" ? "aspect-[4/3] w-full" : "w-28 h-28 rounded-xl"
      }`}
    >
      <ProductCoverImage
        imageUrl={Array.isArray(p.imageUrls) ? p.imageUrls[0] : null}
        alt={p.name}
        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
      />
      {p.hasPromotion && p.discount > 0 && (
        <span className="absolute top-3 left-3 rounded-full bg-dobby-pure-onyx px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm">
          -{p.discount}%
        </span>
      )}
      {!p.isActive && (
        <span className="absolute top-3 right-3 rounded-full bg-black/70 px-2.5 py-1 text-[11px] font-medium text-white">
          Inactivo
        </span>
      )}
    </div>
  );

  const activeToggle = (
    <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        role="switch"
        aria-checked={p.isActive}
        aria-label={p.isActive ? "Desactivar producto" : "Activar producto"}
        disabled={togglingActive || !canWrite}
        onClick={() => onToggleActive(!p.isActive)}
        className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-dobby-pure-onyx/30 disabled:opacity-50 ${
          p.isActive ? "bg-dobby-pure-onyx" : "bg-dobby-pure-mist"
        }`}
      >
        <span
          className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform mt-0.5 ${
            p.isActive ? "translate-x-5" : "translate-x-0.5"
          }`}
        />
      </button>
      <span className="text-xs text-dobby-pure-graphite">{p.isActive ? "Activo" : "Inactivo"}</span>
    </div>
  );

  const variantList = hasMultiple ? (
    <ul className="mt-3 space-y-1.5">
      {variants.slice(0, 3).map((s, i) => (
        <li
          key={s.id ?? `${s.name}-${i}`}
          className="flex items-baseline gap-2 text-[13px] text-dobby-pure-onyx"
        >
          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-dobby-pure-onyx" />
          <span className="min-w-0 flex-1 truncate">{s.name}</span>
          <span className="grow border-b border-dotted border-dobby-pure-mist mx-1" />
          <span className="shrink-0 font-semibold tabular-nums">
            {formatMoney(variantUnit(Number(s.price) || 0))}
          </span>
        </li>
      ))}
      {variants.length > 3 && (
        <li className="pl-3.5 text-xs text-dobby-pure-ash">+{variants.length - 3} más</li>
      )}
    </ul>
  ) : null;

  if (viewMode === "list") {
    return (
      <article
        className={`group rounded-2xl border border-dobby-pure-mist bg-white shadow-sm hover:shadow-md transition overflow-hidden ${
          !p.isActive ? "opacity-80" : ""
        }`}
      >
        <div className="flex items-stretch gap-4 p-3">
          <button
            type="button"
            onClick={onClick}
            className="shrink-0 focus:outline-none focus:ring-2 focus:ring-dobby-pure-onyx/30 rounded-xl"
          >
            {imageBlock}
          </button>
          <div className="min-w-0 flex-1 flex flex-col py-0.5">
            <button type="button" onClick={onClick} className="w-full text-left focus:outline-none rounded">
              <h3 className="font-bold text-dobby-pure-onyx truncate" title={p.name}>
                {p.name}
              </h3>
              <p className="text-sm text-dobby-pure-ash truncate mt-0.5" title={p.shop?.name}>
                {p.shop?.name ?? "—"}
              </p>
              {description ? (
                <p className="text-sm text-dobby-pure-graphite mt-1 line-clamp-2">{description}</p>
              ) : null}
            </button>
            {comboSummary ? (
              <p className="mt-2 text-xs text-dobby-pure-ash">Combo · {comboSummary}</p>
            ) : null}
            {variantList}
            <div className="mt-auto pt-3 flex items-center justify-between gap-3">
              {!hasMultiple ? (
                <div className="flex items-baseline gap-2 min-w-0">
                  <span className="text-xl font-bold text-dobby-pure-onyx tabular-nums">
                    {formatMoney(displayPrice)}
                  </span>
                  {p.hasPromotion && p.discount > 0 && (
                    <span className="text-xs text-dobby-pure-ash line-through tabular-nums">
                      {formatMoney(originalPrice)}
                    </span>
                  )}
                </div>
              ) : (
                <span className="text-xs text-dobby-pure-ash tabular-nums">
                  {p.quantitySold ?? 0} vendido{(p.quantitySold ?? 0) === 1 ? "" : "s"}
                </span>
              )}
              {activeToggle}
            </div>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article
      className={`group flex flex-col rounded-2xl border border-dobby-pure-mist bg-white shadow-sm hover:shadow-md transition overflow-hidden ${
        !p.isActive ? "opacity-80" : ""
      }`}
    >
      <button
        type="button"
        onClick={onClick}
        className="w-full text-left focus:outline-none focus:ring-2 focus:ring-inset focus:ring-dobby-pure-onyx/30"
      >
        {imageBlock}
        <div className="px-4 pt-4">
          <h3 className="text-[17px] font-bold text-dobby-pure-onyx leading-snug line-clamp-2" title={p.name}>
            {p.name}
          </h3>
          <p className="text-sm text-dobby-pure-ash mt-1 truncate" title={p.shop?.name}>
            {p.shop?.name ?? "—"}
          </p>
          {description ? (
            <p className="text-sm text-dobby-pure-graphite mt-1.5 line-clamp-2 leading-snug">{description}</p>
          ) : null}
        </div>
      </button>
      <div className="px-4 pb-4 pt-1 flex flex-col flex-1">
        {comboSummary ? (
          <p className="mt-2 text-xs text-dobby-pure-ash">Combo · {comboSummary}</p>
        ) : null}
        {variantList}
        <div className="mt-auto pt-4">
          <div className="flex items-center justify-between gap-3">
            {!hasMultiple ? (
              <div className="flex items-baseline gap-2 min-w-0">
                <span className="text-2xl font-bold text-dobby-pure-onyx tabular-nums tracking-tight">
                  {formatMoney(displayPrice)}
                </span>
                {p.hasPromotion && p.discount > 0 && (
                  <span className="text-sm text-dobby-pure-ash line-through tabular-nums">
                    {formatMoney(originalPrice)}
                  </span>
                )}
              </div>
            ) : (
              <span className="text-xs text-dobby-pure-ash tabular-nums">
                {p.quantitySold ?? 0} vendido{(p.quantitySold ?? 0) === 1 ? "" : "s"}
              </span>
            )}
            {activeToggle}
          </div>
          <button
            type="button"
            onClick={onClick}
            className="mt-3 w-full inline-flex items-center justify-center gap-2 rounded-xl bg-dobby-pure-onyx px-4 py-2.5 text-sm font-semibold text-white hover:bg-dobby-pure-carbon transition"
          >
            <IconCart className="w-4 h-4" />
            Ver producto
          </button>
        </div>
      </div>
    </article>
  );
}

export default function ProductsPage() {
  const { canWrite } = useAdminAccess();
  const [products, setProducts] = useState<Product[]>([]);
  const [shops, setShops] = useState<Shop[]>([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState<"closed" | "create" | "edit">("closed");
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
  const [sortBy, setSortBy] = useState<SortKey>("recent");
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [page, setPage] = useState(1);
  const emptyForm = {
    shopId: "",
    name: "",
    description: "",
    saleType: "unique" as SaleType,
    price: "",
    variantRows: [{ name: "", price: "" }] as { name: string; price: string }[],
    withOptions: false,
    comboGroups: [] as ComboGroupForm[],
    imageUrls: [] as string[],
    hasPromotion: false,
    discount: 0,
    isActive: true,
    category: DEFAULT_PRODUCT_CATEGORY,
  };
  const [form, setForm] = useState(emptyForm);
  const [editId, setEditId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [imageUploading, setImageUploading] = useState(false);
  const productImageInputRef = useRef<HTMLInputElement>(null);

  const selectedShop = shops.find((s) => s.id === form.shopId);
  const formShopIsCarWash = isCarWashShop(selectedShop);
  const formShopIsRestaurant = isRestaurantShop(selectedShop);

  function applyShopToForm(shopId: string) {
    const shop = shops.find((s) => s.id === shopId);
    const previous = shops.find((s) => s.id === form.shopId);
    const typeChanged = (shop?.type ?? "") !== (previous?.type ?? "");
    setForm((f) => ({
      ...f,
      shopId,
      ...(typeChanged
        ? {
            category: categoryForShop(shop),
            saleType: "unique" as SaleType,
            variantRows: [{ name: "", price: "" }],
            comboGroups: [],
          }
        : {}),
    }));
  }

  function load() {
    Promise.all([
      apiFetch("/api/products", { headers: authHeaders() }).then((r) => r.json()),
      apiFetch("/api/shops", { headers: authHeaders() }).then((r) => r.json()),
    ])
      .then(([prods, shopList]) => {
        setProducts(Array.isArray(prods) ? prods : []);
        setShops(Array.isArray(shopList) ? shopList : []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }

  useEffect(() => load(), []);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, categoryFilter, sortBy]);

  const filteredProducts = useMemo(() => {
    let list = [...products];
    if (categoryFilter !== "all") {
      list = list.filter((p) => p.category === categoryFilter);
    }
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.shop?.name ?? "").toLowerCase().includes(q)
      );
    }
    list.sort((a, b) => {
      switch (sortBy) {
        case "name":
          return a.name.localeCompare(b.name, "es");
        case "price_asc":
          return Number(a.price) - Number(b.price);
        case "price_desc":
          return Number(b.price) - Number(a.price);
        case "sold":
          return (b.quantitySold ?? 0) - (a.quantitySold ?? 0);
        case "recent":
        default:
          return (
            new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime()
          );
      }
    });
    return list;
  }, [products, categoryFilter, searchQuery, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / PAGE_SIZE));
  const paginatedProducts = filteredProducts.slice(
    (page - 1) * PAGE_SIZE,
    page * PAGE_SIZE
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const normalizedDiscount = Number(form.discount);
    if (!Number.isInteger(normalizedDiscount) || normalizedDiscount < 0 || normalizedDiscount > 100) {
      alert("El descuento debe ser un entero entre 0 y 100.");
      return;
    }
    const url = editId ? `/api/products/${editId}` : "/api/products";
    const method = editId ? "PUT" : "POST";
    const resolvedCategory = formShopIsCarWash
      ? CAR_WASH_PRODUCT_CATEGORY
      : form.category;
    const variants = formShopIsRestaurant ? variantsFromForm(form) : [];
    if (formShopIsRestaurant && variants.length === 0) {
      alert(
        form.saleType === "variants"
          ? "Agrega al menos una presentación con nombre y precio."
          : "El precio es obligatorio."
      );
      return;
    }
    let optionGroups: { name: string; minSelect: number; maxSelect: number; options: { name: string; price: number }[] }[] = [];
    const sendGroups =
      formShopIsRestaurant &&
      (form.saleType === "combo" || (form.saleType === "variants" && form.withOptions));
    if (sendGroups) {
      const parsed = optionGroupsFromForm(form.comboGroups ?? []);
      if (typeof parsed === "string") {
        alert(parsed);
        return;
      }
      optionGroups = parsed;
    }
    if (!form.shopId) {
      alert("Selecciona una tienda.");
      return;
    }
    if (!formShopIsRestaurant && (form.price === "" || Number.isNaN(Number(form.price)))) {
      alert("El precio es obligatorio.");
      return;
    }
    const pricePayload = formShopIsRestaurant
      ? { variants, optionGroups }
      : { price: form.price ? Number(form.price) : undefined, variants: [], optionGroups: [] };
    const body = {
      shopId: form.shopId,
      name: form.name,
      description: form.description || null,
      ...pricePayload,
      imageUrls: form.imageUrls,
      hasPromotion: form.hasPromotion,
      discount: normalizedDiscount,
      isActive: form.isActive,
      category: resolvedCategory,
    };
    const res = await apiFetch(url, {
      method,
      headers: authHeaders(),
      body: JSON.stringify(body),
    });
    if (res.ok) {
      setModal("closed");
      setEditId(null);
      setForm({
        ...emptyForm,
        shopId: shops[0]?.id || "",
        category: categoryForShop(shops[0]),
      });
      load();
    } else {
      const data = await res.json().catch(() => ({}));
      alert(data.error || "No se pudo guardar el producto");
    }
  }

  function openCreate() {
    setModal("create");
    setEditId(null);
    const first = shops[0];
    setForm({
      ...emptyForm,
      shopId: first?.id || "",
      category: categoryForShop(first),
    });
  }

  function openEdit(p: Product) {
    setEditId(p.id);
    const variants = productVariants(p);
    const loadedGroups = Array.isArray(p.optionGroups) ? p.optionGroups : [];
    const multiple = variants.length > 1;
    const unica = variants.length === 0 || (variants.length === 1 && isUnicaName(variants[0]?.name));
    const saleType: SaleType = multiple ? "variants" : loadedGroups.length > 0 ? "combo" : unica ? "unique" : "variants";
    const withOptions = multiple && loadedGroups.length > 0;
    setForm({
      shopId:
        p.shopId ||
        p.shop?.id ||
        shops.find((s) => s.name === p.shop?.name)?.id ||
        "",
      name: p.name,
      description: p.description || "",
      saleType,
      withOptions,
      price: saleType === "variants" ? String(p.price) : String(variants[0]?.price ?? p.price),
      variantRows:
        saleType === "variants"
          ? variants.map((v) => ({ name: v.name, price: String(v.price) }))
          : [{ name: "", price: "" }],
      comboGroups: loadedGroups.length > 0
        ? loadedGroups.map((group) => ({
            name: group.name,
            minSelect: group.minSelect,
            maxSelect: group.maxSelect,
            imageUrl: group.imageUrl ?? "",
            options: group.options.map((option) => ({
              name: option.name,
              imageUrl: option.imageUrl ?? "",
              price: String(option.price ?? 0),
            })),
          }))
        : [],
      imageUrls: Array.isArray(p.imageUrls) ? [...p.imageUrls] : [],
      hasPromotion: !!p.hasPromotion,
      discount: Number.isFinite(Number(p.discount)) ? Number(p.discount) : 0,
      isActive: p.isActive,
      category: isCarWashShop(p.shop)
        ? CAR_WASH_PRODUCT_CATEGORY
        : ((PRODUCT_CATEGORIES.some((c) => c.value === p.category)
            ? p.category
            : DEFAULT_PRODUCT_CATEGORY) as ProductCategoryValue),
    });
    setModal("edit");
  }

  async function uploadComboPhoto(file: File): Promise<string | null> {
    if (!file.type.startsWith("image/")) {
      alert("Solo se permiten imágenes (JPEG, PNG, GIF, WebP).");
      return null;
    }
    setImageUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await apiFetch("/api/upload/product-image", {
        method: "POST",
        headers: { ...authHeadersForUpload() },
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "Error al subir la imagen");
        return null;
      }
      return typeof data.url === "string" ? data.url : null;
    } finally {
      setImageUploading(false);
    }
  }

  async function handleProductImageChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files?.length) return;
    const currentCount = form.imageUrls.length;
    const slotsLeft = MAX_PHOTOS - currentCount;
    if (slotsLeft <= 0) {
      alert(`Máximo ${MAX_PHOTOS} fotos.`);
      e.target.value = "";
      return;
    }
    const toUpload = Array.from(files)
      .filter((f) => f.type.startsWith("image/"))
      .slice(0, slotsLeft);
    if (toUpload.length === 0) {
      alert("Solo se permiten imágenes (JPEG, PNG, GIF, WebP).");
      e.target.value = "";
      return;
    }
    setImageUploading(true);
    try {
      const newUrls: string[] = [];
      for (const file of toUpload) {
        const formData = new FormData();
        formData.append("file", file);
        const res = await apiFetch("/api/upload/product-image", {
          method: "POST",
          headers: { ...authHeadersForUpload() },
          body: formData,
        });
        const data = await res.json();
        if (!res.ok) {
          alert(data.error || "Error al subir la imagen");
          break;
        }
        newUrls.push(data.url);
      }
      if (newUrls.length > 0) {
        setForm((f) => ({ ...f, imageUrls: [...f.imageUrls, ...newUrls].slice(0, MAX_PHOTOS) }));
      }
    } catch {
      alert("Error al subir la imagen");
    } finally {
      setImageUploading(false);
      if (productImageInputRef.current) productImageInputRef.current.value = "";
    }
  }

  function removeProductImage(index: number) {
    setForm((f) => ({ ...f, imageUrls: f.imageUrls.filter((_, i) => i !== index) }));
  }

  async function handleToggleActive(product: Product, active: boolean) {
    setTogglingId(product.id);
    try {
      const res = await apiFetch(`/api/products/${product.id}`, {
        method: "PUT",
        headers: authHeaders(),
        body: JSON.stringify({ isActive: active }),
      });
      if (res.ok) {
        setProducts((prev) =>
          prev.map((item) => (item.id === product.id ? { ...item, isActive: active } : item))
        );
      } else {
        const data = await res.json().catch(() => ({}));
        alert(typeof data?.error === "string" ? data.error : "No se pudo actualizar el estado");
        load();
      }
    } finally {
      setTogglingId(null);
    }
  }

  return (
    <div className="max-w-6xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Productos</h1>
          <p className="text-sm text-gray-500 mt-1">
            Explora nuestro catálogo de alimentos y bebidas
          </p>
        </div>
        <WriteOnly>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center justify-center gap-2 bg-dobby-600 text-white px-5 py-2.5 rounded-lg font-medium hover:bg-dobby-700 transition shrink-0"
          >
            <IconPlus className="w-5 h-5" />
            Añadir producto
          </button>
        </WriteOnly>
      </div>

      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 mb-6">
        <div className="flex flex-wrap gap-2">
          {CATEGORY_TABS.map((tab) => {
            const active = categoryFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategoryFilter(tab.id)}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-medium border transition ${
                  active
                    ? "bg-dobby-600 text-white border-dobby-600 shadow-sm"
                    : "bg-white text-gray-600 border-gray-200 hover:border-dobby-300 hover:text-dobby-700"
                }`}
              >
                <span aria-hidden className="text-base leading-none">
                  {tab.icon}
                </span>
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px] sm:min-w-[240px]">
            <IconSearch className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar productos..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-dobby-500/30 focus:border-dobby-400"
            />
          </div>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortKey)}
            className="border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-dobby-500/30"
          >
            <option value="recent">Más recientes</option>
            <option value="sold">Más vendido</option>
            <option value="name">Nombre A–Z</option>
            <option value="price_asc">Precio: menor a mayor</option>
            <option value="price_desc">Precio: mayor a menor</option>
          </select>
          <div className="flex rounded-lg border border-gray-200 overflow-hidden">
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              className={`p-2 ${viewMode === "grid" ? "bg-dobby-600 text-white" : "bg-white text-gray-500 hover:bg-gray-50"}`}
              aria-label="Vista en cuadrícula"
            >
              <IconGrid className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              className={`p-2 ${viewMode === "list" ? "bg-dobby-600 text-white" : "bg-white text-gray-500 hover:bg-gray-50"}`}
              aria-label="Vista en lista"
            >
              <IconList className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <p className="text-gray-500 py-12 text-center">Cargando…</p>
      ) : filteredProducts.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gray-200 bg-white py-16 text-center">
          <p className="text-gray-500 text-sm">
            {products.length === 0
              ? "Aún no hay productos registrados."
              : "No hay productos que coincidan con tu búsqueda."}
          </p>
          {products.length === 0 && (
            <WriteOnly>
              <button
                type="button"
                onClick={openCreate}
                className="mt-4 text-sm font-medium text-dobby-600 hover:text-dobby-700"
              >
                Crear el primero →
              </button>
            </WriteOnly>
          )}
        </div>
      ) : (
        <>
          <div
            className={
              viewMode === "grid"
                ? "grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4"
                : "flex flex-col gap-3"
            }
          >
            {paginatedProducts.map((p) => (
              <ProductCard
                key={p.id}
                product={p}
                viewMode={viewMode}
                onClick={() => openEdit(p)}
                onToggleActive={(active) => handleToggleActive(p, active)}
                togglingActive={togglingId === p.id}
              />
            ))}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-2 mt-8">
              {Array.from({ length: totalPages }, (_, i) => i + 1).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setPage(n)}
                  className={`min-w-[2.25rem] h-9 px-2 rounded-lg text-sm font-medium transition ${
                    page === n
                      ? "bg-dobby-600 text-white"
                      : "bg-white border border-gray-200 text-gray-600 hover:border-dobby-300"
                  }`}
                >
                  {n}
                </button>
              ))}
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="h-9 px-3 rounded-lg border border-gray-200 bg-white text-gray-600 hover:border-dobby-300 disabled:opacity-40"
                aria-label="Página siguiente"
              >
                →
              </button>
            </div>
          )}
        </>
      )}

      {modal !== "closed" && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-10">
          <div className="bg-white rounded-xl shadow-xl max-w-lg w-full p-6 max-h-[90vh] overflow-y-auto">
            <h2 className="text-lg font-semibold mb-4">
              {modal === "create" ? "Nuevo producto" : canWrite ? "Editar producto" : "Detalle de producto"}
            </h2>
            <form onSubmit={handleSubmit} className="space-y-3">
              <fieldset disabled={!canWrite} className="space-y-3 min-w-0 border-0 p-0 m-0">
              <div>
                <label className="block text-sm text-gray-600">Tienda</label>
                <select
                  value={form.shopId}
                  onChange={(e) => applyShopToForm(e.target.value)}
                  className="w-full border rounded-lg px-3 py-2"
                  required
                >
                  {form.shopId === "" && (
                    <option value="" disabled>
                      Selecciona una tienda
                    </option>
                  )}
                  {shops.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm text-gray-600">Nombre</label>
                <input
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full border rounded-lg px-3 py-2"
                  required
                />
              </div>
              {formShopIsRestaurant ? (
                <div className="space-y-3">
                  <div>
                    <p className="text-sm text-gray-600">Precio y presentaciones</p>
                    <p className="text-xs text-gray-500 mt-0.5">
                      Precio único, varias presentaciones, o un combo con grupos para elegir.
                    </p>
                    <div className="mt-2 flex flex-wrap gap-4">
                      <label className="inline-flex items-center gap-2 text-sm text-gray-700">
                        <input
                          type="radio"
                          name="saleType"
                          checked={form.saleType === "unique"}
                          onChange={() => setForm((f) => ({ ...f, saleType: "unique" }))}
                        />
                        Precio único
                      </label>
                      <label className="inline-flex items-center gap-2 text-sm text-gray-700">
                        <input
                          type="radio"
                          name="saleType"
                          checked={form.saleType === "variants"}
                          onChange={() =>
                            setForm((f) => ({
                              ...f,
                              saleType: "variants",
                              variantRows:
                                f.variantRows.length > 0 ? f.variantRows : [{ name: "", price: "" }],
                            }))
                          }
                        />
                        Variantes
                      </label>
                      <label className="inline-flex items-center gap-2 text-sm text-gray-700">
                        <input
                          type="radio"
                          name="saleType"
                          checked={form.saleType === "combo"}
                          onChange={() =>
                            setForm((f) => ({
                              ...f,
                              saleType: "combo",
                              comboGroups:
                                f.comboGroups && f.comboGroups.length > 0
                                  ? f.comboGroups
                                  : defaultComboGroups(),
                            }))
                          }
                        />
                        Combo
                      </label>
                    </div>
                  </div>
                  {form.saleType === "unique" || form.saleType === "combo" ? (
                    <div>
                      <label className="block text-xs text-gray-500 mb-1">Precio</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={form.price}
                        onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))}
                        className="w-full border rounded-lg px-3 py-2"
                        placeholder="0.00"
                        required
                      />
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-xs text-gray-500">Presentaciones</p>
                      {form.variantRows.map((row, index) => (
                        <div key={index} className="flex items-center gap-2">
                          <input
                            value={row.name}
                            onChange={(e) =>
                              setForm((f) => ({
                                ...f,
                                variantRows: f.variantRows.map((r, i) =>
                                  i === index ? { ...r, name: e.target.value } : r
                                ),
                              }))
                            }
                            className="flex-1 border rounded-lg px-3 py-2"
                            placeholder="Ej. 6 piezas"
                          />
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={row.price}
                            onChange={(e) =>
                              setForm((f) => ({
                                ...f,
                                variantRows: f.variantRows.map((r, i) =>
                                  i === index ? { ...r, price: e.target.value } : r
                                ),
                              }))
                            }
                            className="w-28 border rounded-lg px-3 py-2"
                            placeholder="0.00"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setForm((f) => ({
                                ...f,
                                variantRows:
                                  f.variantRows.length === 1
                                    ? f.variantRows
                                    : f.variantRows.filter((_, i) => i !== index),
                              }))
                            }
                            className="text-red-500 p-1 disabled:opacity-30"
                            title="Quitar"
                            disabled={form.variantRows.length === 1}
                          >
                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                            </svg>
                          </button>
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={() =>
                          setForm((f) => ({
                            ...f,
                            variantRows: [...f.variantRows, { name: "", price: "" }],
                          }))
                        }
                        className="text-sm text-dobby-700 font-medium hover:underline"
                      >
                        + Agregar presentación
                      </button>
                      <label className="flex items-center gap-2 text-sm text-gray-700">
                        <input
                          type="checkbox"
                          checked={form.withOptions}
                          onChange={(e) =>
                            setForm((f) => ({
                              ...f,
                              withOptions: e.target.checked,
                              comboGroups:
                                e.target.checked && f.comboGroups.length === 0
                                  ? [
                                      {
                                        name: "",
                                        minSelect: 1,
                                        maxSelect: 1,
                                        imageUrl: "",
                                        options: [
                                          { name: "", imageUrl: "", price: "0" },
                                          { name: "", imageUrl: "", price: "0" },
                                        ],
                                      },
                                    ]
                                  : f.comboGroups,
                            }))
                          }
                        />
                        También tiene opciones con extra
                      </label>
                    </div>
                  )}
                  {form.saleType === "combo" || (form.saleType === "variants" && form.withOptions) ? (
                    <div className="space-y-3">
                      <p className="text-xs text-gray-500">
                        El cliente elige dentro de cada grupo. El extra de cada opción se suma al precio. 0 quiere decir que va incluida.
                      </p>
                      {(form.comboGroups ?? []).map((group, groupIndex) => (
                        <div key={groupIndex} className="rounded-lg border border-gray-200 p-3 space-y-2">
                          <div className="flex items-center gap-2">
                            <label className="relative shrink-0 w-11 h-11 rounded-lg border border-gray-200 overflow-hidden bg-gray-50 flex items-center justify-center cursor-pointer" title="Foto del grupo">
                              {group.imageUrl ? (
                                <img src={uploadsUrl(group.imageUrl)} alt="" className="w-full h-full object-cover" />
                              ) : (
                                <span className="text-[10px] text-gray-400">Foto</span>
                              )}
                              <input
                                type="file"
                                accept="image/*"
                                className="absolute inset-0 opacity-0 cursor-pointer"
                                disabled={imageUploading}
                                onChange={async (e) => {
                                  const file = e.target.files?.[0];
                                  e.target.value = "";
                                  if (!file) return;
                                  const url = await uploadComboPhoto(file);
                                  if (!url) return;
                                  setForm((f) => ({
                                    ...f,
                                    comboGroups: f.comboGroups.map((g, i) =>
                                      i === groupIndex ? { ...g, imageUrl: url } : g
                                    ),
                                  }));
                                }}
                              />
                            </label>
                            <input
                              value={group.name}
                              onChange={(e) =>
                                setForm((f) => ({
                                  ...f,
                                  comboGroups: f.comboGroups.map((g, i) =>
                                    i === groupIndex ? { ...g, name: e.target.value } : g
                                  ),
                                }))
                              }
                              className="flex-1 border rounded-lg px-3 py-2 text-sm font-medium"
                              placeholder="Ej. Guiso"
                            />
                            <button
                              type="button"
                              disabled={(form.comboGroups ?? []).length <= 1}
                              onClick={() =>
                                setForm((f) => ({
                                  ...f,
                                  comboGroups:
                                    f.comboGroups.length <= 1
                                      ? f.comboGroups
                                      : f.comboGroups.filter((_, i) => i !== groupIndex),
                                }))
                              }
                              className="text-red-500 p-1 disabled:opacity-30"
                              title="Quitar grupo"
                            >
                              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                              </svg>
                            </button>
                          </div>
                          <div className="flex gap-3">
                            <label className="text-xs text-gray-500">
                              Mínimo
                              <input
                                type="number"
                                min={1}
                                max={20}
                                value={group.minSelect}
                                onChange={(e) => {
                                  const minSelect = Math.max(1, Number(e.target.value) || 1);
                                  setForm((f) => ({
                                    ...f,
                                    comboGroups: f.comboGroups.map((g, i) =>
                                      i === groupIndex
                                        ? { ...g, minSelect, maxSelect: Math.max(g.maxSelect, minSelect) }
                                        : g
                                    ),
                                  }));
                                }}
                                className="mt-1 w-20 border rounded-lg px-2 py-1"
                              />
                            </label>
                            <label className="text-xs text-gray-500">
                              Máximo
                              <input
                                type="number"
                                min={1}
                                max={20}
                                value={group.maxSelect}
                                onChange={(e) => {
                                  const maxSelect = Math.max(group.minSelect, Number(e.target.value) || 1);
                                  setForm((f) => ({
                                    ...f,
                                    comboGroups: f.comboGroups.map((g, i) =>
                                      i === groupIndex ? { ...g, maxSelect } : g
                                    ),
                                  }));
                                }}
                                className="mt-1 w-20 border rounded-lg px-2 py-1"
                              />
                            </label>
                          </div>
                          {group.options.map((option, optionIndex) => (
                            <div key={optionIndex} className="flex items-center gap-2">
                              <label className="relative shrink-0 w-11 h-11 rounded-lg border border-gray-200 overflow-hidden bg-gray-50 flex items-center justify-center cursor-pointer" title="Foto de la opción">
                                {option.imageUrl ? (
                                  <img src={uploadsUrl(option.imageUrl)} alt="" className="w-full h-full object-cover" />
                                ) : (
                                  <span className="text-[10px] text-gray-400">Foto</span>
                                )}
                                <input
                                  type="file"
                                  accept="image/*"
                                  className="absolute inset-0 opacity-0 cursor-pointer"
                                  disabled={imageUploading}
                                  onChange={async (e) => {
                                    const file = e.target.files?.[0];
                                    e.target.value = "";
                                    if (!file) return;
                                    const url = await uploadComboPhoto(file);
                                    if (!url) return;
                                    setForm((f) => ({
                                      ...f,
                                      comboGroups: f.comboGroups.map((g, i) =>
                                        i === groupIndex
                                          ? {
                                              ...g,
                                              options: g.options.map((row, j) =>
                                                j === optionIndex ? { ...row, imageUrl: url } : row
                                              ),
                                            }
                                          : g
                                      ),
                                    }));
                                  }}
                                />
                              </label>
                              <input
                                value={option.name}
                                onChange={(e) =>
                                  setForm((f) => ({
                                    ...f,
                                    comboGroups: f.comboGroups.map((g, i) =>
                                      i === groupIndex
                                        ? {
                                            ...g,
                                            options: g.options.map((row, j) =>
                                              j === optionIndex ? { ...row, name: e.target.value } : row
                                            ),
                                          }
                                        : g
                                    ),
                                  }))
                                }
                                className="flex-1 border rounded-lg px-3 py-2 text-sm"
                                placeholder="Ej. Vegetariana"
                              />
                              <input
                                type="number"
                                min={0}
                                step="0.01"
                                value={option.price}
                                onChange={(e) =>
                                  setForm((f) => ({
                                    ...f,
                                    comboGroups: f.comboGroups.map((g, i) =>
                                      i === groupIndex
                                        ? {
                                            ...g,
                                            options: g.options.map((row, j) =>
                                              j === optionIndex ? { ...row, price: e.target.value } : row
                                            ),
                                          }
                                        : g
                                    ),
                                  }))
                                }
                                className="w-24 border rounded-lg px-2 py-2 text-sm"
                                placeholder="Extra"
                                title="Extra que se suma al precio"
                              />
                              <button
                                type="button"
                                disabled={group.options.length <= 2}
                                onClick={() =>
                                  setForm((f) => ({
                                    ...f,
                                    comboGroups: f.comboGroups.map((g, i) =>
                                      i === groupIndex
                                        ? {
                                            ...g,
                                            options:
                                              g.options.length <= 2
                                                ? g.options
                                                : g.options.filter((_, j) => j !== optionIndex),
                                          }
                                        : g
                                    ),
                                  }))
                                }
                                className="text-gray-400 p-1 disabled:opacity-30"
                                title="Quitar opción"
                              >
                                ×
                              </button>
                            </div>
                          ))}
                          <button
                            type="button"
                            onClick={() =>
                              setForm((f) => ({
                                ...f,
                                comboGroups: f.comboGroups.map((g, i) =>
                                  i === groupIndex ? { ...g, options: [...g.options, { name: "", imageUrl: "", price: "0" }] } : g
                                ),
                              }))
                            }
                            className="text-sm text-dobby-700 font-medium hover:underline"
                          >
                            + Agregar opción
                          </button>
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={() =>
                          setForm((f) => ({
                            ...f,
                            comboGroups: [
                              ...f.comboGroups,
                              { name: "", minSelect: 1, maxSelect: 1, imageUrl: "", options: [{ name: "", imageUrl: "", price: "0" }, { name: "", imageUrl: "", price: "0" }] },
                            ],
                          }))
                        }
                        className="text-sm text-dobby-700 font-medium hover:underline"
                      >
                        + Agregar grupo
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : (
                <div>
                  <label className="block text-sm text-gray-600">Precio</label>
                  <input
                    type="number"
                    step="0.01"
                    value={form.price}
                    onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))}
                    className="w-full border rounded-lg px-3 py-2"
                    required
                  />
                </div>
              )}
              <div>
                <label className="block text-sm text-gray-600">Descripción</label>
                <textarea
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  className="w-full border rounded-lg px-3 py-2"
                  rows={2}
                />
              </div>
              {!formShopIsCarWash ? (
                <div>
                  <label className="block text-sm text-gray-600">Categoría</label>
                  <select
                    value={form.category}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, category: e.target.value as ProductCategoryValue }))
                    }
                    className="w-full border rounded-lg px-3 py-2"
                    required
                  >
                    {productCategoriesForShopType(selectedShop?.type).map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="hasPromotion"
                  checked={form.hasPromotion}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      hasPromotion: e.target.checked,
                      discount: e.target.checked ? f.discount : 0,
                    }))
                  }
                />
                <label htmlFor="hasPromotion" className="text-sm">
                  Tiene promoción
                </label>
              </div>
              <div>
                <label className="block text-sm text-gray-600">Descuento (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  value={form.discount}
                  onChange={(e) => setForm((f) => ({ ...f, discount: Number(e.target.value) }))}
                  disabled={!form.hasPromotion}
                  className="w-full border rounded-lg px-3 py-2 disabled:bg-gray-100 disabled:text-gray-400"
                />
              </div>
              <div>
                <label className="block text-sm text-gray-600">
                  Fotos del producto (máx. {MAX_PHOTOS})
                </label>
                <input
                  ref={productImageInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/gif,image/webp"
                  multiple
                  onChange={handleProductImageChange}
                  disabled={imageUploading || form.imageUrls.length >= MAX_PHOTOS}
                  className="w-full border rounded-lg px-3 py-2 text-sm file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-dobby-50 file:text-dobby-700 file:text-sm file:font-medium"
                />
                {imageUploading && <p className="mt-1 text-xs text-gray-500">Subiendo…</p>}
                {form.imageUrls.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {form.imageUrls.map((url, i) => (
                      <div key={i} className="relative">
                        <img
                          src={uploadsUrl(url)}
                          alt=""
                          className="w-16 h-16 rounded-lg object-cover border bg-gray-100"
                        />
                        <button
                          type="button"
                          onClick={() => removeProductImage(i)}
                          className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-red-500 text-white text-xs leading-none"
                          title="Quitar"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="isActive"
                  checked={form.isActive}
                  onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))}
                />
                <label htmlFor="isActive" className="text-sm">
                  Activo
                </label>
              </div>
              </fieldset>
              <div className="flex gap-2 pt-2">
                <WriteOnly>
                  <button
                    type="submit"
                    className="bg-dobby-600 text-white px-4 py-2 rounded-lg hover:bg-dobby-700"
                  >
                    {modal === "create" ? "Crear" : "Guardar"}
                  </button>
                </WriteOnly>
                <button
                  type="button"
                  onClick={() => setModal("closed")}
                  className="border px-4 py-2 rounded-lg hover:bg-gray-50"
                >
                  {canWrite ? "Cancelar" : "Cerrar"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
