import { useMemo, useState } from "react";

/**
 * Lightweight zero-dependency windowing virtualizer for large tables & Kanban lists.
 * Renders only visible items + overscan to keep DOM size O(viewport) for 10,000+ rows.
 */
export function VirtualizedList({
  items = [],
  itemHeight = 48,
  containerHeight = 360,
  overscan = 4,
  ariaLabel = "Virtualized list",
  renderItem,
}) {
  const [scrollTop, setScrollTop] = useState(0);

  const totalHeight = items.length * itemHeight;
  const { startIndex, endIndex, visibleItems } = useMemo(() => {
    const start = Math.max(0, Math.floor(scrollTop / itemHeight) - overscan);
    const visibleCount = Math.ceil(containerHeight / itemHeight) + overscan * 2;
    const end = Math.min(items.length, start + visibleCount);
    return {
      startIndex: start,
      endIndex: end,
      visibleItems: items.slice(start, end),
    };
  }, [items, scrollTop, itemHeight, containerHeight, overscan]);

  return (
    <div
      role="region"
      aria-label={ariaLabel}
      data-testid="virtualized-list"
      data-rendered-count={visibleItems.length}
      data-total-count={items.length}
      style={{
        height: `${containerHeight}px`,
        overflowY: "auto",
        position: "relative",
        border: "1px solid var(--border-subtle, #334155)",
        borderRadius: "8px",
      }}
      onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
    >
      <div style={{ height: `${totalHeight}px`, position: "relative" }}>
        {visibleItems.map((item, idx) => {
          const absoluteIndex = startIndex + idx;
          return (
            <div
              key={item?.id || item?.complaint_id || absoluteIndex}
              style={{
                position: "absolute",
                top: `${absoluteIndex * itemHeight}px`,
                left: 0,
                right: 0,
                height: `${itemHeight}px`,
                boxSizing: "border-box",
              }}
            >
              {renderItem(item, absoluteIndex)}
            </div>
          );
        })}
      </div>
      <span className="visually-hidden">
        Showing rows {startIndex + 1} to {endIndex} of {items.length}
      </span>
    </div>
  );
}
