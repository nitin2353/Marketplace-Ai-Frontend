import { useState, useEffect, useCallback, useRef, useMemo, memo } from "react";
import {
    IoLogOutOutline,
    IoCloseOutline,
    IoChevronBack,
    IoChevronForward,
    IoOptionsOutline,
} from "react-icons/io5";
import { useNavigate, useLocation } from "react-router-dom";
import toast from "react-hot-toast";

import productApi from "../../api/product.api";
import wishlistApi from "../../api/wishlist.api";
import orderApi from "../../api/order.api";
import JWTService from "../../config/jwt.config";
import GlobalHelper, { FMT } from "../../helper/GlobalHelper";
import { useAuthWrapper } from "../../helper/AuthWrapper";

import ProductCard from "../../components/ProductCard";
import Sidebar from "../../components/Sidebar";
import Toolbar from "../../components/Toolbar";
import SkeletonCard from "../../components/SkeletonCard";
import AddToCartModal from "../../components/AddToCartModal";
import CategorySection from "../../components/CategorySection";

import "../../style/Dashboard.css";
import "../../style/DashboardPro.css";

/* ───────────────────────── constants ───────────────────────── */

const PER_PAGE = 12;
const SEARCH_DEBOUNCE_MS = 250;
const WELCOME_COUPON = "WELCOME10";
const WELCOME_KEY = "pd_welcome_seen";
const RECENT_KEY = "pd_recent_searches";
const MAX_RECENT = 6;
const CART_ROUTE = "/cart";
const DAY_MS = 24 * 60 * 60 * 1000;

const HERO_SLIDES = [
    { id: 1, tag: "🔥 Mega Sale", cta: "Shop the sale", action: "sale", emoji: "🛍️" },
    { id: 2, tag: "✨ Just landed", cta: "See what's new", action: "new", emoji: "🆕" },
    { id: 3, tag: "⭐ Customer favourites", cta: "View top rated", action: "toprated", emoji: "🏆" },
];

const TRUST_ITEMS = [
    { icon: "🖊️", title: "Customization available", text: "Personalize your order to suit your preferences." },
    { icon: "🚚", title: "Fast & reliable delivery", text: "Quick and convenient delivery right to your doorstep." },
    { icon: "🔒", title: "Secure payments", text: "Shop with confidence using secure payment options." },
    { icon: "💬", title: "24/7 support", text: "We're always here to assist you whenever you need us." },
];

const SORT_OPTIONS = [
    { v: "relevance", l: "Relevance" },
    { v: "popular", l: "Most popular" },
    { v: "newest", l: "Newest first" },
    { v: "rating", l: "Top rated" },
    { v: "sale", l: "Biggest discount" },
    { v: "price_low", l: "Price: low to high" },
    { v: "price_high", l: "Price: high to low" },
];

const SECTION_TITLES = {
    all: "All products",
    trending: "Trending now",
    new: "New arrivals",
    sale: "On sale",
    toprated: "Top rated",
    wishlist: "My wishlist",
};

// Sort that makes sense when a section is opened
const SECTION_SORT = { new: "newest", toprated: "rating", trending: "popular", sale: "sale" };

// API section_key → nav section
const SECTION_KEY_MAP = {
    trending: "trending",
    new_arrivals: "new",
    on_sale: "sale",
    top_rated: "toprated",
};

const RATING_OPTIONS = [4.5, 4, 3.5, 3, 0];

/* ───────────────────────── pure helpers ───────────────────────── */

const normalize = (value) =>
    String(value ?? "").toLowerCase().trim().replace(/\s+/g, " ");

const getProductDate = (p) => {
    const d = new Date(p?.created_at ?? p?.createdAt ?? "");
    return Number.isNaN(d.getTime()) ? 0 : d.getTime();
};

const getProductRating = (p) => {
    const r = Number(p?.rating);
    return Number.isFinite(r) ? r : 0;
};

const getProductTitle = (p) => p?.title || p?.name || "Featured product";

const getOriginalPrice = (p) => {
    const price = Number(p?.price);
    const original = Number(
        p?.original_price ?? p?.originalPrice ?? p?.mrp ?? p?.compare_at_price
    );
    return Number.isFinite(original) && original > price ? original : null;
};

const getDiscountPercent = (p) => {
    if (!p) return 0;
    const price = Number(p.price);
    const original = getOriginalPrice(p);
    if (original && Number.isFinite(price) && price >= 0) {
        return Math.round(((original - price) / original) * 100);
    }
    const d = Number(p.discount);
    return Number.isFinite(d) ? Math.max(0, Math.min(100, d)) : 0;
};

const hasTag = (p, name) =>
    Array.isArray(p?.tags) && p.tags.some((t) => normalize(t) === name);

const NAV_RULES = {
    trending: (p) => Number(p.sold || 0) > 500 || hasTag(p, "trending"),
    new: (p) => {
        const created = getProductDate(p);
        const recent = created > 0 && created <= Date.now() && Date.now() - created <= 30 * DAY_MS;
        return recent || hasTag(p, "new arrival");
    },
    sale: (p) => getDiscountPercent(p) > 0,
    toprated: (p) => getProductRating(p) >= 4.5,
};

const SORTERS = {
    newest: (a, b) => getProductDate(b) - getProductDate(a),
    rating: (a, b) => getProductRating(b) - getProductRating(a),
    popular: (a, b) => Number(b.sold || 0) - Number(a.sold || 0),
    price_low: (a, b) => Number(a.price) - Number(b.price),
    price_high: (a, b) => Number(b.price) - Number(a.price),
    sale: (a, b) => getDiscountPercent(b) - getDiscountPercent(a),
};

/**
 * Build the search index ONCE per product list (not on every keystroke):
 * dedupes products and pre-computes lowercase text buckets by importance.
 */
function buildIndex(products) {
    const seen = new Set();
    const index = [];
    (Array.isArray(products) ? products : []).forEach((product, i) => {
        if (!product || typeof product !== "object") return;
        const identity = product.id ?? product.product_id ?? product.sku ?? product.slug ?? product.url_slug;
        const key = identity != null && String(identity).trim() !== ""
            ? `p:${String(identity).trim().toLowerCase()}`
            : `i:${i}`;
        if (seen.has(key)) return;
        seen.add(key);

        index.push({
            product,
            order: index.length,
            category: normalize(product.category),
            tags: Array.isArray(product.tags) ? product.tags.map(normalize) : [],
            title: normalize(`${product.title ?? ""} ${product.name ?? ""}`),
            meta: normalize(`${product.category ?? ""} ${product.brand ?? ""}`),
            rest: normalize(
                [product.description, product.sku, product.slug, ...(Array.isArray(product.tags) ? product.tags : [])]
                    .filter(Boolean)
                    .join(" ")
            ),
        });
    });
    return index;
}

/** Every token must match somewhere; title hits weigh more than description hits. 0 = no match. */
function scoreItem(item, tokens) {
    let total = 0;
    for (const t of tokens) {
        let s = 0;
        if (item.title.startsWith(t) || item.title.includes(` ${t}`)) s = 5;
        else if (item.title.includes(t)) s = 3;
        else if (item.meta.includes(t)) s = 2;
        else if (item.rest.includes(t)) s = 1;
        if (!s) return 0;
        total += s;
    }
    return total;
}

function getPageRange(page, total) {
    if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
    const out = [1];
    const start = Math.max(2, page - 1);
    const end = Math.min(total - 1, page + 1);
    if (start > 2) out.push("gap-l");
    for (let i = start; i <= end; i++) out.push(i);
    if (end < total - 1) out.push("gap-r");
    out.push(total);
    return out;
}

function getTimeLeft() {
    const end = new Date();
    end.setHours(23, 59, 59, 999);
    const s = Math.max(0, Math.floor((end - new Date()) / 1000));
    return { h: Math.floor(s / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
}

const pad = (n) => String(n).padStart(2, "0");

const readJSON = (key, fallback) => {
    try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
    } catch {
        return fallback;
    }
};
const writeJSON = (key, value) => {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage blocked */ }
};

async function copyCoupon() {
    try {
        await navigator.clipboard.writeText(WELCOME_COUPON);
        toast.success("Coupon code copied!");
    } catch {
        toast.error("Couldn't copy. Code: " + WELCOME_COUPON);
    }
}

/* ───────────────────────── hooks ───────────────────────── */

function useDebounced(value, delay) {
    const [debounced, setDebounced] = useState(value);
    useEffect(() => {
        const id = setTimeout(() => setDebounced(value), delay);
        return () => clearTimeout(id);
    }, [value, delay]);
    return debounced;
}

function useEscape(onClose) {
    useEffect(() => {
        const onKey = (e) => e.key === "Escape" && onClose();
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [onClose]);
}

/* ───────────────────────── Hero banner ───────────────────────── */

function HeroBanner({ products, onCta }) {
    const slides = useMemo(() => {
        const withProducts = HERO_SLIDES
            .map((slide, i) => ({ ...slide, product: products[i] }))
            .filter((s) => s.product);
        return withProducts.length ? withProducts : [{ ...HERO_SLIDES[0], product: null, tag: "🛍️ Welcome" }];
    }, [products]);

    const [idx, setIdx] = useState(0);
    const [paused, setPaused] = useState(false);

    const reduceMotion = useMemo(
        () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
        []
    );

    const go = useCallback(
        (n) => setIdx((n + slides.length) % slides.length),
        [slides.length]
    );

    useEffect(() => {
        if (idx >= slides.length) setIdx(0);
    }, [idx, slides.length]);

    useEffect(() => {
        if (paused || reduceMotion || slides.length < 2) return;
        const timer = setTimeout(() => setIdx((c) => (c + 1) % slides.length), 5000);
        return () => clearTimeout(timer);
    }, [paused, reduceMotion, slides.length, idx]);

    const slide = slides[idx] || slides[0];
    const product = slide.product;
    const name = getProductTitle(product);
    const discount = getDiscountPercent(product);
    const rating = getProductRating(product);
    const original = getOriginalPrice(product);

    let title = "Discover products you'll love";
    let subtitle = "Explore our latest products and offers.";
    if (product) {
        if (slide.action === "sale") {
            title = discount > 0 ? `${discount}% off ${name}` : name;
            subtitle = "Limited-time price. Grab it before the offer ends.";
        } else if (slide.action === "new") {
            title = name;
            subtitle = "Just added to the store. Be among the first to try it.";
        } else {
            title = name;
            subtitle = `Rated ${rating.toFixed(1)} out of 5 by our customers.`;
        }
    }

    const tag = slide.action === "sale" && product && discount > 0
        ? `🔥 ${discount}% OFF`
        : slide.action === "toprated" && product
            ? `⭐ ${rating.toFixed(1)} rated`
            : slide.tag;

    return (
        <section
            className="lp-hero"
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
            onFocus={() => setPaused(true)}
            onBlur={() => setPaused(false)}
            aria-roledescription="carousel"
            aria-label="Featured offers"
        >
            <div className="lp-hero-slide" key={slide.id} aria-live={paused ? "polite" : "off"}>
                <div className="lp-hero-text">
                    <span className="lp-hero-tag">{tag}</span>
                    <h1>{title}</h1>
                    <p>{subtitle}</p>

                    {product && Number.isFinite(Number(product.price)) && (
                        <div className="lp-hero-price">
                            <strong>{FMT(product.price)}</strong>
                            {original && <s>{FMT(original)}</s>}
                        </div>
                    )}

                    <div className="lp-hero-cta">
                        <button className="lp-btn-light" onClick={() => onCta(slide.action)}>{slide.cta}</button>
                        <button className="lp-btn-ghost" onClick={() => onCta("all")}>Browse all</button>
                    </div>
                </div>

                <div className="lp-hero-visual">
                    {product?.img ? (
                        <img src={product.img} alt={name} loading="eager" decoding="async" />
                    ) : (
                        <span className="lp-hero-emoji" aria-hidden="true">{slide.emoji}</span>
                    )}
                </div>
            </div>

            {slides.length > 1 && (
                <>
                    <button className="lp-hero-arrow prev" onClick={() => go(idx - 1)} aria-label="Previous slide"><IoChevronBack /></button>
                    <button className="lp-hero-arrow next" onClick={() => go(idx + 1)} aria-label="Next slide"><IoChevronForward /></button>

                    <div className="lp-hero-dots">
                        {slides.map((s, i) => (
                            <button
                                key={s.id}
                                className={i === idx ? "on" : ""}
                                onClick={() => setIdx(i)}
                                aria-label={`Go to slide ${i + 1}`}
                                aria-current={i === idx}
                            />
                        ))}
                    </div>

                    {!reduceMotion && (
                        <div className={`lp-hero-progress ${paused ? "paused" : ""}`} aria-hidden="true">
                            <i key={`${slide.id}-${idx}`} />
                        </div>
                    )}
                </>
            )}
        </section>
    );
}

/* ───────────────────────── Flash sale strip (own timer, isolated re-renders) ───────────────────────── */

function FlashStrip({ onCopy }) {
    const [t, setT] = useState(getTimeLeft);
    useEffect(() => {
        const id = setInterval(() => setT(getTimeLeft()), 1000);
        return () => clearInterval(id);
    }, []);

    return (
        <div className="lp-flash">
            <div className="lp-flash-left">
                <span className="lp-flash-title">⚡ Flash sale ends today</span>
                <div className="lp-timer" role="timer" aria-label="Time left in sale">
                    <span>{pad(t.h)}</span>:<span>{pad(t.m)}</span>:<span>{pad(t.s)}</span>
                </div>
            </div>
            <div className="lp-flash-right">
                <button className="lp-code dx-btn-reset" onClick={onCopy} title="Copy coupon code">
                    Use code <strong>{WELCOME_COUPON}</strong>
                </button>
            </div>
        </div>
    );
}

/* ───────────────────────── Popups ───────────────────────── */

function WelcomePopup({ onClose, onShop }) {
    useEscape(onClose);

    return (
        <div className="lp-overlay" onClick={onClose}>
            <div
                className="lp-popup lp-welcome"
                role="dialog"
                aria-modal="true"
                aria-label="Welcome offer"
                onClick={(e) => e.stopPropagation()}
            >
                <button className="lp-close" onClick={onClose} aria-label="Close"><IoCloseOutline /></button>
                <div className="lp-welcome-art" aria-hidden="true">🎁</div>
                <div className="lp-welcome-body">
                    <h2>Get 10% off your first order</h2>
                    <p>Use this coupon at checkout and save on anything in the store.</p>
                    <div className="lp-coupon">
                        <span>{WELCOME_COUPON}</span>
                        <button onClick={copyCoupon}>Copy code</button>
                    </div>
                    <button className="lp-btn-main" onClick={() => { onShop(); onClose(); }}>Start shopping</button>
                    <button className="lp-link" onClick={onClose}>No thanks</button>
                </div>
            </div>
        </div>
    );
}

function AddedPopup({ item, onClose, onViewCart }) {
    useEscape(onClose);
    useEffect(() => {
        const t = setTimeout(onClose, 6000);
        return () => clearTimeout(t);
    }, [onClose]);

    return (
        <div className="lp-added" role="status">
            <div className="lp-added-head">
                <span className="lp-added-check">✓</span>
                <strong>Added to cart</strong>
                <button className="lp-close sm" onClick={onClose} aria-label="Close"><IoCloseOutline /></button>
            </div>
            <div className="lp-added-body">
                {item?.img && <img src={item.img} alt="" />}
                <div className="lp-added-info">
                    <div className="lp-added-title">{item?.title}</div>
                    {item?.price != null && <div className="lp-added-price">{FMT(item.price)}</div>}
                </div>
            </div>
            <div className="lp-added-actions">
                <button className="lp-btn-main sm" onClick={onViewCart}>View cart</button>
                <button className="lp-btn-sec sm" onClick={onClose}>Keep shopping</button>
            </div>
        </div>
    );
}

function CompareModal({ items, onClose, onRemove, onClear }) {
    useEscape(onClose);

    // Highlight the best value in each comparable row
    const best = useMemo(() => {
        const pick = (fn, dir) => {
            const vals = items.map((p) => fn(p));
            const target = dir === "min" ? Math.min(...vals) : Math.max(...vals);
            const allSame = vals.every((v) => v === vals[0]);
            return allSame || !Number.isFinite(target) || target <= 0 && dir === "max"
                ? new Set()
                : new Set(items.filter((p) => fn(p) === target).map((p) => p.id));
        };
        return {
            Price: pick((p) => Number(p.price), "min"),
            Discount: pick((p) => getDiscountPercent(p), "max"),
            Rating: pick((p) => getProductRating(p), "max"),
        };
    }, [items]);

    const rows = [
        { label: "Brand", render: (p) => p.brand || "—" },
        { label: "Category", render: (p) => p.category || "—" },
        { label: "Price", render: (p) => FMT(p.price) },
        { label: "Discount", render: (p) => (getDiscountPercent(p) > 0 ? `${getDiscountPercent(p)}% off` : "—") },
        { label: "Rating", render: (p) => (p.rating ? `${p.rating} ★` : "—") },
        { label: "Availability", render: (p) => (Number(p.stock) > 0 ? "In stock" : "Out of stock") },
    ];

    return (
        <div className="lp-overlay" onClick={onClose}>
            <div
                className="lp-popup lp-compare"
                role="dialog"
                aria-modal="true"
                aria-label="Compare products"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="lp-compare-head">
                    <h3>Compare products</h3>
                    <button className="lp-close sm" onClick={onClose} aria-label="Close"><IoCloseOutline /></button>
                </div>
                <div className="lp-compare-scroll">
                    <table className="lp-compare-table">
                        <thead>
                            <tr>
                                <th />
                                {items.map((p) => (
                                    <th key={p.id}>
                                        {p.img && <img src={p.img} alt={p.title} />}
                                        <div className="lp-compare-name">{p.title}</div>
                                        <button className="lp-link" onClick={() => onRemove(p)}>Remove</button>
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((r) => (
                                <tr key={r.label}>
                                    <td className="lp-compare-label">{r.label}</td>
                                    {items.map((p) => (
                                        <td key={p.id} className={best[r.label]?.has(p.id) ? "dx-best" : ""}>
                                            {r.render(p)}
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                <div className="lp-compare-foot">
                    <button className="lp-btn-sec" onClick={onClear}>Clear all</button>
                    <button className="lp-btn-main" onClick={onClose}>Done</button>
                </div>
            </div>
        </div>
    );
}

/* ───────────────────────── Main page ───────────────────────── */

const Card = memo(ProductCard);

export default function ProductDashboard() {
    const navigate = useNavigate();
    const location = useLocation();
    const { isLike, setIsLike } = useAuthWrapper();

    // data
    const [rawProducts, setRawProducts] = useState([]);
    const [categorySections, setCategorySections] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [orderCount, setOrderCount] = useState(0);
    const [isTokenAvailable, setIsTokenAvailable] = useState(false);

    // search + filters
    const [search, setSearch] = useState(() => new URLSearchParams(location.search).get("search") || "");
    const [category, setCategory] = useState("");
    const [navSection, setNavSection] = useState("all");
    const [sortBy, setSortBy] = useState("relevance");
    const [priceMax, setPriceMax] = useState(20000);
    const [minRating, setMinRating] = useState(0);
    const [activeTags, setActiveTags] = useState([]);
    const [inStockOnly, setInStockOnly] = useState(false);
    const [showFilters, setShowFilters] = useState(false);
    const [showAllProducts, setShowAllProducts] = useState(false);
    const [page, setPage] = useState(1);
    const [recent, setRecent] = useState(() => readJSON(RECENT_KEY, []));

    // UI
    const [wishlist, setWishlist] = useState([]);
    const [cart] = useState([]);
    const [compareList, setCompare] = useState([]);
    const [sidebarOpen, setSidebar] = useState(window.innerWidth >= 992);
    const [cartModal, setCartModal] = useState(null);
    const [addedItem, setAddedItem] = useState(null);
    const [showWelcome, setShowWelcome] = useState(false);
    const [showCompare, setShowCompare] = useState(false);
    const [showTop, setShowTop] = useState(false);

    const searchRef = useRef();
    const contentRef = useRef();
    const aliveRef = useRef(true);
    const lastUrlSearch = useRef(search);

    const debouncedSearch = useDebounced(search, SEARCH_DEBOUNCE_MS);

    useEffect(() => {
        aliveRef.current = true;
        return () => { aliveRef.current = false; };
    }, []);

    /* ── data fetching ── */

    const fetchProductData = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const { data } = await productApi.getAllProducts();
            const rows = Array.isArray(data?.data)
                ? data.data
                : Array.isArray(data?.data?.rows) ? data.data.rows : [];
            if (aliveRef.current) setRawProducts(rows.map(GlobalHelper.API_FIELDS_MAP.products));
        } catch (err) {
            console.error("Failed to fetch products:", err);
            if (aliveRef.current) setError("We couldn't load the products. Check your connection and try again.");
        } finally {
            if (aliveRef.current) setLoading(false);
        }
    }, []);

    const fetchCategorySections = useCallback(async () => {
        try {
            const res = await productApi.getCategorySections();
            if (res?.success && aliveRef.current) {
                setCategorySections(
                    res.data.map((section) => ({
                        ...section,
                        products: (Array.isArray(section.products) ? section.products : [])
                            .map(GlobalHelper.API_FIELDS_MAP.products),
                    }))
                );
            }
        } catch (err) {
            console.error("Failed to fetch category sections:", err);
        }
    }, []);

    const fetchWishlist = useCallback(async () => {
        try {
            const { data } = await wishlistApi.getAllWishlistItems();
            if (data?.success && aliveRef.current) setIsLike((data.data || []).map((e) => e.id));
        } catch (err) {
            console.error("Failed to fetch wishlist:", err);
        }
    }, [setIsLike]);

    const fetchOrderCount = useCallback(async () => {
        try {
            const tokenDetail = JWTService?.decodeTokenDetails();
            const { data } = await orderApi.getCustomerOrders(tokenDetail?.id);
            if (aliveRef.current) setOrderCount(Array.isArray(data) ? data.length : 0);
        } catch (err) {
            console.error("Failed to fetch orders:", err);
        }
    }, []);

    useEffect(() => {
        fetchProductData();
        fetchCategorySections();
        if (JWTService.isTokenAvailable()) {
            fetchWishlist();
            fetchOrderCount();
            setIsTokenAvailable(true);
        }
    }, [fetchProductData, fetchCategorySections, fetchWishlist, fetchOrderCount]);

    /* ── URL <-> search sync (shareable links, header search box works from any page) ── */

    useEffect(() => {
        const q = new URLSearchParams(location.search).get("search") || "";
        if (q === lastUrlSearch.current) return;
        lastUrlSearch.current = q;
        setSearch(q);
    }, [location.search]);

    useEffect(() => {
        const params = new URLSearchParams(location.search);
        const current = params.get("search") || "";
        const next = debouncedSearch.trim();
        if (current === next) return;
        lastUrlSearch.current = next;
        if (next) params.set("search", next); else params.delete("search");
        navigate({ search: params.toString() ? `?${params}` : "" }, { replace: true });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [debouncedSearch]);

    // remember meaningful searches
    useEffect(() => {
        const q = debouncedSearch.trim();
        if (q.length < 2) return;
        setRecent((prev) => {
            const next = [q, ...prev.filter((r) => normalize(r) !== normalize(q))].slice(0, MAX_RECENT);
            writeJSON(RECENT_KEY, next);
            return next;
        });
    }, [debouncedSearch]);

    /* ── global listeners ── */

    useEffect(() => {
        const onResize = () => setSidebar(window.innerWidth >= 992);
        const onScroll = () => setShowTop(window.scrollY > 500);
        const onKey = (e) => {
            // "/" focuses search, like most large stores
            const tag = e.target?.tagName;
            if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
            if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag) || e.target?.isContentEditable) return;
            if (searchRef.current?.focus) {
                e.preventDefault();
                searchRef.current.focus();
            }
        };
        window.addEventListener("resize", onResize);
        window.addEventListener("scroll", onScroll, { passive: true });
        window.addEventListener("keydown", onKey);
        return () => {
            window.removeEventListener("resize", onResize);
            window.removeEventListener("scroll", onScroll);
            window.removeEventListener("keydown", onKey);
        };
    }, []);

    // Welcome popup: once per browser, after a short delay
    useEffect(() => {
        let seen = false;
        try { seen = !!localStorage.getItem(WELCOME_KEY); } catch { /* storage blocked */ }
        if (seen) return;
        const t = setTimeout(() => setShowWelcome(true), 3000);
        return () => clearTimeout(t);
    }, []);

    const closeWelcome = useCallback(() => {
        setShowWelcome(false);
        try { localStorage.setItem(WELCOME_KEY, "1"); } catch { /* ignore */ }
    }, []);

    /* ── derived data ── */

    const index = useMemo(() => buildIndex(rawProducts), [rawProducts]);

    const dataMaxPrice = useMemo(() => {
        const max = index.reduce((m, it) => Math.max(m, Number(it.product.price) || 0), 0);
        return Math.max(100, Math.ceil(max / 100) * 100);
    }, [index]);

    useEffect(() => { setPriceMax(dataMaxPrice); }, [dataMaxPrice]);

    const categories = useMemo(() => {
        const counts = new Map();
        index.forEach(({ product }) => {
            if (!product.category) return;
            counts.set(product.category, (counts.get(product.category) || 0) + 1);
        });
        return [...counts.entries()]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 12)
            .map(([name, count]) => ({ name, count }));
    }, [index]);

    const popularTags = useMemo(() => {
        const counts = new Map();
        index.forEach(({ product }) => {
            (Array.isArray(product.tags) ? product.tags : []).forEach((t) => {
                const key = normalize(t);
                if (!key) return;
                const prev = counts.get(key);
                counts.set(key, { label: prev?.label || String(t), count: (prev?.count || 0) + 1 });
            });
        });
        return [...counts.entries()]
            .sort((a, b) => b[1].count - a[1].count)
            .slice(0, 14)
            .map(([key, v]) => ({ key, label: v.label }));
    }, [index]);

    const heroProducts = useMemo(() => {
        const available = index.map((i) => i.product).filter((p) => Number(p.stock) > 0);
        const top = (list, cmp) => [...list].sort(cmp)[0];
        return [
            top(available.filter((p) => getDiscountPercent(p) > 0), SORTERS.sale),
            top(available.filter((p) => getProductDate(p) > 0), SORTERS.newest),
            top(
                available.filter((p) => getProductRating(p) > 0),
                (a, b) => getProductRating(b) - getProductRating(a) || Number(b.sold || 0) - Number(a.sold || 0)
            ),
        ];
    }, [index]);

    const wishedSet = useMemo(() => new Set((isLike || []).map(String)), [isLike]);
    const comparedSet = useMemo(() => new Set(compareList.map((p) => String(p.id))), [compareList]);

    const priceActive = priceMax < dataMaxPrice;
    const filtersCount =
        activeTags.length + (minRating > 0 ? 1 : 0) + (priceActive ? 1 : 0) + (inStockOnly ? 1 : 0);
    const query = debouncedSearch.trim();

    const hasQuery = Boolean(
        query || category || navSection !== "all" || filtersCount > 0 || sortBy !== "relevance"
    );
    const isDefaultView = !hasQuery && !showAllProducts;
    const showSections = isDefaultView && categorySections.length > 0;
    const showLanding = isDefaultView && !loading && !error;

    /* ── filter + search + sort ── */

    const filtered = useMemo(() => {
        const tokens = normalize(query).split(" ").filter(Boolean);
        const rule = NAV_RULES[navSection];
        const catKey = normalize(category);
        const tagKeys = activeTags.map(normalize);

        const scored = [];
        for (const item of index) {
            const { product } = item;

            let score = 0;
            if (tokens.length) {
                score = scoreItem(item, tokens);
                if (!score) continue;
            }
            if (catKey && item.category !== catKey) continue;
            if (rule && !rule(product)) continue;
            if (navSection === "wishlist" && !wishedSet.has(String(product.id))) continue;

            const price = Number(product.price);
            if (!Number.isFinite(price) || price < 0 || price > priceMax) continue;
            if (getProductRating(product) < minRating) continue;
            if (inStockOnly && !(Number(product.stock) > 0)) continue;
            if (tagKeys.length && !tagKeys.every((t) => item.tags.includes(t))) continue;

            scored.push({ product, score, order: item.order });
        }

        const sorter = SORTERS[sortBy];
        scored.sort((a, b) => {
            if (sorter) {
                const diff = sorter(a.product, b.product);
                if (diff) return diff;
            } else if (tokens.length && b.score !== a.score) {
                return b.score - a.score; // relevance when searching
            }
            return a.order - b.order; // stable
        });

        return scored.map((s) => s.product);
    }, [index, query, category, navSection, wishedSet, priceMax, minRating, inStockOnly, activeTags, sortBy]);

    const totalPages = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
    const safePage = Math.min(page, totalPages);
    const paged = useMemo(
        () => filtered.slice((safePage - 1) * PER_PAGE, safePage * PER_PAGE),
        [filtered, safePage]
    );

    useEffect(() => { setPage(1); }, [query, category, navSection, priceMax, minRating, inStockOnly, activeTags, sortBy]);

    /* ── actions ── */

    const scrollToContent = useCallback(() => {
        contentRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, []);

    const applySection = useCallback((key, { browseAll = false } = {}) => {
        setNavSection(key);
        setCategory("");
        setSearch("");
        setPage(1);
        setShowAllProducts(browseAll);
        setSortBy(SECTION_SORT[key] || "relevance");
    }, []);

    const goSection = useCallback((key) => {
        applySection(key, { browseAll: key === "all" });
        if (key === "all") scrollToContent();
        else window.scrollTo({ top: 0, behavior: "smooth" });
    }, [applySection, scrollToContent]);

    // Sidebar calls this with the same signature as a state setter
    const handleNavChange = useCallback((next) => {
        const key = typeof next === "function" ? next(navSection) : next;
        applySection(key);
    }, [applySection, navSection]);

    const pickCategory = useCallback((name) => {
        setNavSection("all");
        setCategory(name);
        setSortBy("relevance");
        setPage(1);
        scrollToContent();
    }, [scrollToContent]);

    const handleSeeAll = useCallback((section) => {
        if (section.category) {
            const match = categories.find((c) => normalize(c.name) === normalize(section.category));
            if (match) pickCategory(match.name);
            else { applySection("all"); setSearch(section.category); }
        } else if (SECTION_KEY_MAP[section.section_key]) {
            applySection(SECTION_KEY_MAP[section.section_key]);
        } else {
            goSection("all");
        }
        window.scrollTo({ top: 0, behavior: "smooth" });
    }, [categories, pickCategory, applySection, goSection]);

    const clearFilters = useCallback(() => {
        setActiveTags([]);
        setMinRating(0);
        setPriceMax(dataMaxPrice);
        setInStockOnly(false);
    }, [dataMaxPrice]);

    const clearAll = useCallback(() => {
        clearFilters();
        setSearch("");
        setCategory("");
        setNavSection("all");
        setSortBy("relevance");
        setShowAllProducts(false);
        setPage(1);
    }, [clearFilters]);

    const toggleTag = useCallback((key) => {
        setActiveTags((t) => (t.includes(key) ? t.filter((x) => x !== key) : [...t, key]));
    }, []);

    const goToPage = useCallback((n) => {
        setPage(n);
        scrollToContent();
    }, [scrollToContent]);

    const addToast = useCallback((msg) => { toast.success(msg); }, []);
    const addToCart = useCallback((product) => setCartModal(product), []);
    const handleView = useCallback((product) => {
        if (product?.id != null) navigate(`/product/${product.id}`);
    }, [navigate]);

    const createWishlist = useCallback(async (product) => {
        if (!JWTService.isTokenAvailable()) {
            toast.error("Please log in to save items to your wishlist.");
            return;
        }
        // optimistic update, roll back if the API fails
        const before = isLike || [];
        const wished = before.map(String).includes(String(product.id));
        setIsLike(wished ? before.filter((id) => String(id) !== String(product.id)) : [...before, product.id]);
        try {
            const result = await wishlistApi.toogleWishlist({ id: product.id });
            if (!result?.success) throw new Error(result?.message || "Couldn't update wishlist");
            toast.success(result?.data?.message || result?.message || "Wishlist updated");
            fetchWishlist();
        } catch (err) {
            setIsLike(before);
            toast.error(err?.message || "Couldn't update wishlist");
        }
    }, [isLike, setIsLike, fetchWishlist]);

    const toggleCompare = useCallback((product) => {
        setCompare((c) => {
            if (c.some((x) => x.id === product.id)) return c.filter((x) => x.id !== product.id);
            if (c.length >= 3) { toast.error("You can compare up to 3 products."); return c; }
            addToast(`${String(product.title || "Product").slice(0, 22)} added to compare`);
            return [...c, product];
        });
    }, [addToast]);

    /* ── active filter chips ── */

    const activeChips = [];
    if (query) activeChips.push({ key: "q", label: `“${query}”`, clear: () => setSearch("") });
    if (category) activeChips.push({ key: "c", label: category, clear: () => setCategory("") });
    if (navSection !== "all") activeChips.push({ key: "n", label: SECTION_TITLES[navSection], clear: () => applySection("all") });
    if (priceActive) activeChips.push({ key: "p", label: `Under ${FMT(priceMax)}`, clear: () => setPriceMax(dataMaxPrice) });
    if (minRating > 0) activeChips.push({ key: "r", label: `${minRating}+ stars`, clear: () => setMinRating(0) });
    if (inStockOnly) activeChips.push({ key: "s", label: "In stock", clear: () => setInStockOnly(false) });
    activeTags.forEach((t) => {
        const label = popularTags.find((p) => p.key === t)?.label || t;
        activeChips.push({ key: `t-${t}`, label, clear: () => toggleTag(t) });
    });

    /* ── render ── */

    const sidebarShown = sidebarOpen && window.innerWidth >= 992;

    const barTitle = query
        ? `Results for “${query}”`
        : category || (isDefaultView ? "Shop by collection" : SECTION_TITLES[navSection] || "Products");

    const cardProps = (p, i) => ({
        product: p,
        setCartModal,
        onAdd: addToCart,
        onWishlist: createWishlist,
        onCompare: toggleCompare,
        onView: handleView,
        isWished: wishedSet.has(String(p.id)),
        isCompared: comparedSet.has(String(p.id)),
        delay: Math.min(i, 11) * 0.04,
    });

    const emptyIsWishlist = navSection === "wishlist" && !query;

    return (
        <div className="pd-shell">
            <Sidebar
                cart={cart}
                sidebarOpen={sidebarOpen}
                navSection={navSection}
                wishlist={wishlist}
                IoLogOutOutline={IoLogOutOutline}
                IoCloseOutline={IoCloseOutline}
                fmt={FMT}
                setSidebar={setSidebar}
                setNavSection={handleNavChange}
            />

            <div
                className="pd-main"
                style={{
                    marginLeft: sidebarShown ? "var(--sidebar-w)" : 0,
                    transition: "margin-left 0.3s ease",
                    width: sidebarShown ? "calc(100vw - var(--sidebar-w))" : "100vw",
                }}
            >
                <Toolbar
                    searchRef={searchRef}
                    search={search}
                    cart={cart}
                    wishlist={wishlist}
                    setWishlist={setWishlist}
                    setRawProducts={setRawProducts}
                    setSidebar={setSidebar}
                    addToast={addToast}
                    setSearch={setSearch}
                />

                <main className="lp-body" style={{ paddingBottom: compareList.length ? 110 : 24 }}>
                    {/* Landing top */}
                    {showLanding && (
                        <>
                            <HeroBanner products={heroProducts} onCta={goSection} />
                            {(orderCount < 1 || !isTokenAvailable) && <FlashStrip onCopy={copyCoupon} />}
                        </>
                    )}

                    {/* Category chips */}
                    {!loading && categories.length > 0 && (
                        <nav className="lp-cats" aria-label="Shop by category">
                            <button
                                className={`lp-cat ${!category && !query && navSection === "all" ? "on" : ""}`}
                                onClick={clearAll}
                            >
                                All
                            </button>
                            {categories.map((c) => (
                                <button
                                    key={c.name}
                                    className={`lp-cat ${category === c.name ? "on" : ""}`}
                                    onClick={() => (category === c.name ? setCategory("") : pickCategory(c.name))}
                                    aria-pressed={category === c.name}
                                >
                                    {c.name}
                                </button>
                            ))}
                        </nav>
                    )}

                    {/* Recent searches (landing only) */}
                    {showLanding && recent.length > 0 && (
                        <div className="dx-recent">
                            <span>Recent searches</span>
                            {recent.map((r) => (
                                <button key={r} onClick={() => { setSearch(r); scrollToContent(); }}>{r}</button>
                            ))}
                            <button
                                className="dx-recent-clear"
                                onClick={() => { setRecent([]); writeJSON(RECENT_KEY, []); }}
                            >
                                Clear
                            </button>
                        </div>
                    )}

                    {/* Trust badges */}
                    {showLanding && (
                        <div className="lp-trust">
                            {TRUST_ITEMS.map((t) => (
                                <div key={t.title} className="lp-trust-item">
                                    <span className="lp-trust-icon" aria-hidden="true">{t.icon}</span>
                                    <div>
                                        <div className="lp-trust-title">{t.title}</div>
                                        <div className="lp-trust-text">{t.text}</div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}

                    <div ref={contentRef} className="lp-anchor" />

                    {/* Results bar */}
                    {!loading && !(error && rawProducts.length === 0) && (
                        <div className="dx-bar fu">
                            <div className="dx-bar-title">
                                <h2>{barTitle}</h2>
                                {!showSections && (
                                    <p aria-live="polite">
                                        <strong>{filtered.length}</strong> {filtered.length === 1 ? "product" : "products"}
                                        {filtered.length > 0 && totalPages > 1 && <> · page {safePage} of {totalPages}</>}
                                    </p>
                                )}
                            </div>

                            <div className="dx-bar-tools">
                                <label className="dx-switch">
                                    <input
                                        type="checkbox"
                                        checked={inStockOnly}
                                        onChange={(e) => setInStockOnly(e.target.checked)}
                                    />
                                    <span className="dx-switch-track" />
                                    In stock only
                                </label>

                                <select
                                    className="pd-select"
                                    value={sortBy}
                                    onChange={(e) => setSortBy(e.target.value)}
                                    aria-label="Sort products"
                                >
                                    {SORT_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
                                </select>

                                <button
                                    className={`pd-filter-btn ${showFilters ? "active" : ""}`}
                                    onClick={() => setShowFilters((f) => !f)}
                                    aria-expanded={showFilters}
                                >
                                    <IoOptionsOutline /> Filters
                                    {filtersCount > 0 && <span className="dx-filter-count">{filtersCount}</span>}
                                </button>
                            </div>
                        </div>
                    )}

                    {/* Filter panel */}
                    {showFilters && (
                        <div className="dx-panel">
                            <div className="dx-panel-block">
                                <label className="pd-label" htmlFor="dx-price">
                                    Max price: <strong style={{ color: "var(--p)" }}>{FMT(priceMax)}</strong>
                                </label>
                                <div className="pd-range-wrap">
                                    <span style={{ fontSize: ".72rem", color: "#bbb", fontWeight: 700 }}>₹0</span>
                                    <input
                                        id="dx-price"
                                        type="range"
                                        className="pd-range"
                                        min={0}
                                        max={dataMaxPrice}
                                        step={100}
                                        value={Math.min(priceMax, dataMaxPrice)}
                                        style={{ "--rv": `${(Math.min(priceMax, dataMaxPrice) / dataMaxPrice) * 100}%` }}
                                        onChange={(e) => setPriceMax(+e.target.value)}
                                    />
                                    <span style={{ fontSize: ".72rem", color: "#bbb", fontWeight: 700 }}>{FMT(dataMaxPrice)}</span>
                                </div>
                            </div>

                            <div className="dx-panel-block">
                                <span className="pd-label">Minimum rating</span>
                                <div className="dx-rating-opts" role="radiogroup" aria-label="Minimum rating">
                                    {RATING_OPTIONS.map((r) => (
                                        <button
                                            key={r}
                                            role="radio"
                                            aria-checked={minRating === r}
                                            className={`dx-opt ${minRating === r ? "on" : ""}`}
                                            onClick={() => setMinRating(r)}
                                        >
                                            {r === 0 ? "Any" : <><span className="dx-star">★</span> {r}+</>}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {popularTags.length > 0 && (
                                <div className="dx-panel-block">
                                    <span className="pd-label">Tags</span>
                                    <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                                        {popularTags.map((t) => (
                                            <button
                                                key={t.key}
                                                className={`pd-tag dx-btn-reset ${activeTags.includes(t.key) ? "active" : ""}`}
                                                aria-pressed={activeTags.includes(t.key)}
                                                onClick={() => toggleTag(t.key)}
                                            >
                                                {t.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}

                            <div className="dx-panel-foot">
                                <span className="dx-pager-info">
                                    {filtered.length} {filtered.length === 1 ? "product matches" : "products match"} your filters
                                </span>
                                <div style={{ display: "flex", gap: 10 }}>
                                    <button className="lp-btn-sec sm" onClick={clearFilters} disabled={!filtersCount}>Reset filters</button>
                                    <button className="lp-btn-main sm" onClick={() => setShowFilters(false)}>Show results</button>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Active chips */}
                    {activeChips.length > 0 && (
                        <div className="dx-chips" aria-label="Active filters">
                            {activeChips.map((c) => (
                                <button key={c.key} className="dx-chip dx-btn-reset" onClick={c.clear} aria-label={`Remove filter ${c.label}`}>
                                    {c.label} <IoCloseOutline />
                                </button>
                            ))}
                            <button className="dx-chip-clear" onClick={clearAll}>Clear all</button>
                        </div>
                    )}

                    {/* Partial failure notice */}
                    {error && rawProducts.length > 0 && (
                        <div className="dx-notice" role="alert">
                            <span>{error}</span>
                            <button className="lp-btn-sec sm" onClick={fetchProductData}>Retry</button>
                        </div>
                    )}

                    {/* ── PRODUCT CONTENT ── */}
                    {loading ? (
                        <div className="pd-grid" aria-busy="true">
                            {Array.from({ length: 10 }).map((_, i) => <SkeletonCard key={i} />)}
                        </div>
                    ) : error && rawProducts.length === 0 ? (
                        <div className="pd-empty fu" role="alert">
                            <div style={{ fontSize: "3rem", marginBottom: 12 }}>⚠️</div>
                            <h4>Unable to load products</h4>
                            <p>{error}</p>
                            <button className="lp-btn-main" onClick={fetchProductData}>Try again</button>
                        </div>
                    ) : showSections ? (
                        <div className="category-sections-wrapper">
                            {categorySections.map((section, i) => (
                                <CategorySection
                                    index={i}
                                    key={section.section_key || section.id || i}
                                    title={section.title}
                                    products={section.products || []}
                                    onSeeAll={() => handleSeeAll(section)}
                                    setCartModal={setCartModal}
                                    addToCart={addToCart}
                                    createWishlist={createWishlist}
                                    toggleCompare={toggleCompare}
                                    setSelected={handleView}
                                    isLike={isLike || []}
                                    compareList={compareList}
                                    showBanner={i === 2}
                                    bannerText={`Explore our ${section.title} collection and find your favourites.`}
                                />
                            ))}
                        </div>
                    ) : paged.length === 0 ? (
                        <div className="pd-empty fu">
                            <div style={{ fontSize: "3rem", marginBottom: 12 }}>{emptyIsWishlist ? "💔" : "🔍"}</div>
                            <h4>{emptyIsWishlist ? "Your wishlist is empty" : query ? `No results for “${query}”` : "No products found"}</h4>
                            <p>
                                {emptyIsWishlist
                                    ? "Tap the heart on any product to save it here."
                                    : filtersCount > 0
                                        ? "Try removing a filter or searching with fewer words."
                                        : "Check the spelling or try a more general word."}
                            </p>
                            {!emptyIsWishlist && categories.length > 0 && (
                                <div className="dx-empty-chips">
                                    {categories.slice(0, 6).map((c) => (
                                        <button key={c.name} className="dx-opt dx-btn-reset" onClick={() => { clearAll(); pickCategory(c.name); }}>
                                            {c.name}
                                        </button>
                                    ))}
                                </div>
                            )}
                            <div className="dx-empty-actions">
                                {filtersCount > 0 && <button className="lp-btn-sec" onClick={clearFilters}>Reset filters</button>}
                                <button className="lp-btn-main" onClick={clearAll}>Browse all products</button>
                            </div>
                        </div>
                    ) : (
                        <div className="pd-grid">
                            {paged.map((p, i) => <Card key={p.id ?? `${safePage}-${i}`} {...cardProps(p, i)} />)}
                        </div>
                    )}

                    {/* Pagination */}
                    {!loading && !showSections && totalPages > 1 && (
                        <nav className="dx-pager fu" aria-label="Pagination">
                            <div className="dx-pager-row">
                                <button className="pd-pg-btn" disabled={safePage === 1} onClick={() => goToPage(safePage - 1)} aria-label="Previous page">‹</button>
                                {getPageRange(safePage, totalPages).map((p) =>
                                    typeof p === "string" ? (
                                        <span key={p} className="dx-pager-gap" aria-hidden="true">…</span>
                                    ) : (
                                        <button
                                            key={p}
                                            className={`pd-pg-btn ${safePage === p ? "on" : ""}`}
                                            aria-current={safePage === p ? "page" : undefined}
                                            onClick={() => goToPage(p)}
                                        >
                                            {p}
                                        </button>
                                    )
                                )}
                                <button className="pd-pg-btn" disabled={safePage === totalPages} onClick={() => goToPage(safePage + 1)} aria-label="Next page">›</button>
                            </div>
                            <span className="dx-pager-info">
                                Showing {(safePage - 1) * PER_PAGE + 1}–{Math.min(safePage * PER_PAGE, filtered.length)} of {filtered.length}
                            </span>
                        </nav>
                    )}
                </main>
            </div>

            {/* ══ POPUPS ══ */}
            {cartModal && (
                <AddToCartModal
                    item={cartModal}
                    onClose={() => setCartModal(null)}
                    onSuccess={() => { setAddedItem(cartModal); setCartModal(null); }}
                />
            )}

            {addedItem && (
                <AddedPopup
                    item={addedItem}
                    onClose={() => setAddedItem(null)}
                    onViewCart={() => { setAddedItem(null); navigate(CART_ROUTE); }}
                />
            )}

            {showWelcome && <WelcomePopup onClose={closeWelcome} onShop={() => goSection("all")} />}

            {showCompare && compareList.length > 0 && (
                <CompareModal
                    items={compareList}
                    onClose={() => setShowCompare(false)}
                    onRemove={toggleCompare}
                    onClear={() => { setCompare([]); setShowCompare(false); }}
                />
            )}

            {/* ══ COMPARE BAR ══ */}
            {compareList.length > 0 && (
                <div className="pd-compare-bar" style={{ left: sidebarShown ? "var(--sidebar-w)" : 0, transition: "left .3s ease" }}>
                    <span className="lp-compare-label">⚖️ Compare ({compareList.length}/3)</span>
                    {compareList.map((p) => (
                        <div key={p.id} className="pd-compare-slot">
                            <img src={p.img} alt={p.title} />
                            <button className="pd-compare-rm dx-btn-reset" onClick={() => toggleCompare(p)} aria-label={`Remove ${p.title} from compare`}>✕</button>
                        </div>
                    ))}
                    {Array.from({ length: 3 - compareList.length }).map((_, i) => (
                        <div key={i} className="pd-compare-slot" aria-hidden="true">+</div>
                    ))}
                    {compareList.length >= 2 && (
                        <button className="pd-cmp-btn" onClick={() => setShowCompare(true)}>Compare now</button>
                    )}
                    <button className="lp-compare-clear" onClick={() => setCompare([])}>Clear</button>
                </div>
            )}

            {/* ══ BACK TO TOP ══ */}
            {showTop && (
                <button
                    className="lp-top"
                    style={{ bottom: compareList.length ? 96 : 24 }}
                    onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
                    aria-label="Back to top"
                >
                    ↑
                </button>
            )}
        </div>
    );
}