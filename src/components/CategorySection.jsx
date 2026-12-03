
import React, {
    memo,
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState
} from "react";

import ProductCard from "./ProductCard";
import {
    IoArrowBack,
    IoArrowForward,
    IoSparklesOutline,
    IoGridOutline
} from "react-icons/io5";

import "../style/category-section.css";

const SCROLL_FACTOR = 0.85;
const SCROLL_THRESHOLD = 2;

const CategorySection = ({
    index = 0,
    title = "Featured Collection",
    products = [],
    onSeeAll,
    setCartModal,
    addToCart,
    createWishlist,
    toggleCompare,
    setSelected,
    isLike = [],
    compareList = [],
    showBanner = false,
    bannerText = "Discover products selected for you",
}) => {
    const scrollRef = useRef(null);
    const resizeObserverRef = useRef(null);

    const [scrollState, setScrollState] = useState({
        canScrollLeft: false,
        canScrollRight: false
    });

    // Safely normalize product data.
    const validProducts = useMemo(() => {
        if (!Array.isArray(products)) return [];

        return products.filter(
            product =>
                product &&
                product.id !== undefined &&
                product.id !== null
        );
    }, [products]);
 
    // Fast wishlist lookup.
    const wishlistSet = useMemo(() => {
        return new Set(Array.isArray(isLike) ? isLike : []);
    }, [isLike]);

    // Fast comparison lookup.
    const compareSet = useMemo(() => {
        return new Set(
            Array.isArray(compareList)
                ? compareList.map(item => item?.id)
                : []
        );
    }, [compareList]);

    // Check the current horizontal scroll position.
    const updateScrollState = useCallback(() => {
        const container = scrollRef.current;

        if (!container) return;

        const {
            scrollLeft,
            scrollWidth,
            clientWidth
        } = container;

        const maxScroll = scrollWidth - clientWidth;

        setScrollState({
            canScrollLeft: scrollLeft > SCROLL_THRESHOLD,
            canScrollRight:
                maxScroll > SCROLL_THRESHOLD &&
                scrollLeft < maxScroll - SCROLL_THRESHOLD
        });
    }, []);

    // Scroll products smoothly.
    const scroll = useCallback((direction) => {
        const container = scrollRef.current;

        if (!container) return;

        const distance = container.clientWidth * SCROLL_FACTOR;

        container.scrollBy({
            left: direction === "left" ? -distance : distance,
            behavior: "smooth"
        });
    }, []);

    // Update carousel controls when content or screen size changes.
    useEffect(() => {
        const container = scrollRef.current;

        if (!container) return;

        let animationFrame;

        const scheduleUpdate = () => {
            cancelAnimationFrame(animationFrame);

            animationFrame = requestAnimationFrame(updateScrollState);
        };

        container.addEventListener("scroll", scheduleUpdate, {
            passive: true
        });

        if (typeof ResizeObserver !== "undefined") {
            resizeObserverRef.current = new ResizeObserver(scheduleUpdate);

            resizeObserverRef.current.observe(container);

            Array.from(container.children).forEach(child => {
                resizeObserverRef.current.observe(child);
            });
        } else {
            window.addEventListener("resize", scheduleUpdate);
        }

        scheduleUpdate();

        return () => {
            cancelAnimationFrame(animationFrame);

            container.removeEventListener("scroll", scheduleUpdate);

            resizeObserverRef.current?.disconnect();
            resizeObserverRef.current = null;

            window.removeEventListener("resize", scheduleUpdate);
        };
    }, [validProducts.length, updateScrollState]);

    // Scroll using keyboard arrow keys when the carousel is focused.
    const handleKeyDown = useCallback((event) => {
        if (event.key === "ArrowRight") {
            event.preventDefault();
            scroll("right");
        }

        if (event.key === "ArrowLeft") {
            event.preventDefault();
            scroll("left");
        }
    }, [scroll]);

    // Do not render empty sections.
    if (validProducts.length === 0) return null;

    return (
        <section
            className="ash-category-section"
            aria-label={`${title} products`}
        >
            { showBanner  && (
                <div className="ash-category-banner">

                    <div className="ash-category-banner-content">

                        <div className="ash-category-banner-icon">
                            <IoSparklesOutline />
                        </div>

                        <div>
                            <h3>Find something you'll love</h3>
                            <p>{bannerText}</p>
                        </div>

                    </div>

                    {typeof onSeeAll === "function" && (
                        <button
                            type="button"
                            onClick={onSeeAll}
                            className="ash-banner-link"
                        >
                            Explore now
                            <IoArrowForward />
                        </button>
                    )}

                    <div className="ash-banner-decoration" aria-hidden="true">
                        ✦
                    </div>

                </div>
            )}

            {/* SECTION HEADER */}
            <div className="ash-category-header">

                <div className="ash-category-heading">

                    <div className="ash-category-heading-icon">
                        <IoGridOutline />
                    </div>

                    <div className="ash-category-heading-content">
                        <span className="ash-category-eyebrow">
                            EXPLORE COLLECTION
                        </span>

                        <h2 className="ash-category-title">
                            {title}
                        </h2>

                        <span className="ash-category-count">
                            {validProducts.length}{" "}
                            {validProducts.length === 1 ? "product" : "products"}
                        </span>
                    </div>

                </div>

                <div className="ash-category-actions">

                    {/* DESKTOP CAROUSEL CONTROLS */}
                    <div className="ash-scroll-controls">

                        <button
                            type="button"
                            className="ash-scroll-btn"
                            onClick={() => scroll("left")}
                            disabled={!scrollState.canScrollLeft}
                            aria-label={`Scroll ${title} products left`}
                            title="Previous products"
                        >
                            <IoArrowBack />
                        </button>

                        <button
                            type="button"
                            className="ash-scroll-btn"
                            onClick={() => scroll("right")}
                            disabled={!scrollState.canScrollRight}
                            aria-label={`Scroll ${title} products right`}
                            title="Next products"
                        >
                            <IoArrowForward />
                        </button>

                    </div>

                    {typeof onSeeAll === "function" && (
                        <button
                            type="button"
                            className="ash-see-all-btn"
                            onClick={onSeeAll}
                        >
                            See all
                            <IoArrowForward />
                        </button>
                    )}

                </div>

            </div>  
                    
            {/* OPTIONAL COLLECTION BANNER */}
            
            {/* PRODUCTS CAROUSEL */}
            <div className="ash-category-carousel-wrapper">

                <div
                    ref={scrollRef}
                    className="ash-product-carousel"
                    role="region"
                    aria-label={`${title} product carousel`}
                    tabIndex={0}
                    onKeyDown={handleKeyDown}
                >
                    {validProducts.map((product, index) => (
                        <div
                            className="ash-product-carousel-item"
                            key={product.id}
                        >
                            <ProductCard
                                product={product}
                                setCartModal={setCartModal}
                                onAdd={addToCart}
                                onWishlist={createWishlist}
                                onCompare={toggleCompare}
                                onView={setSelected}
                                isWished={wishlistSet.has(product.id)}
                                isCompared={compareSet.has(product.id)}
                                delay={Math.min(index * 0.035, 0.25)}
                            />
                        </div>
                    ))}
                </div>

                {/* MOBILE SCROLL INDICATOR */}
                <div className="ash-mobile-scroll-hint" aria-hidden="true">
                    <span />
                </div>

            </div>

        </section>
    );
};

export default memo(CategorySection);
