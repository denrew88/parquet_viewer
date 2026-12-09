import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, FilePlus2, FolderOpen } from "lucide-react";
import {
  clampSidebarWidth,
  sidebarMaximum,
  sidebarWidthForKey,
  SIDEBAR_BREAKPOINT,
  SIDEBAR_DEFAULT_WIDTH,
} from "./sidebarLayout";

export function NotebookSidebar({
  children,
  onNew,
  onOpen,
  analysis,
  selectionVersion,
}: {
  children: ReactNode;
  onNew(): void;
  onOpen(): void;
  analysis: ReactNode;
  selectionVersion: number;
}) {
  const [viewport, setViewport] = useState(() => window.innerWidth);
  const [expanded, setExpanded] = useState(() => window.innerWidth > SIDEBAR_BREAKPOINT);
  const [preferredWidth, setPreferredWidth] = useState(SIDEBAR_DEFAULT_WIDTH);
  const toggle = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ x: number; width: number; preferred: number; pointer: number } | null>(
    null,
  );
  const narrow = viewport <= SIDEBAR_BREAKPOINT;
  const width = clampSidebarWidth(preferredWidth, viewport);
  const layout = expanded ? (narrow ? "overlay" : "docked") : "rail";
  useEffect(() => {
    const resize = () => setViewport(window.innerWidth);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  useEffect(() => {
    if (narrow) setExpanded(false);
  }, [narrow]);
  useEffect(() => {
    if (narrow) setExpanded(false);
  }, [selectionVersion, narrow]);
  const fold = () => {
    setExpanded(false);
    toggle.current?.focus();
  };
  return (
    <div
      className="notebook-host"
      data-sidebar-layout={layout}
      style={{ "--notebook-sidebar-width": `${width}px` } as CSSProperties}
    >
      {layout === "overlay" && (
        <button
          className="notebook-sidebar-scrim"
          aria-label="Collapse notebook sidebar overlay"
          onClick={fold}
        />
      )}
      <nav
        className="notebook-sidebar"
        data-testid="notebook-sidebar"
        data-layout={layout}
        aria-label="Notebook controls"
        onKeyDown={(event) => {
          if (
            !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey &&
            [
              "ArrowUp",
              "ArrowDown",
              "ArrowLeft",
              "ArrowRight",
              "Home",
              "End",
              "Delete",
              "Backspace",
            ].includes(event.key)
          )
            event.stopPropagation();
          if (
            event.key === "Escape" &&
            !event.defaultPrevented &&
            expanded &&
            !document.querySelector("[role='menu'],[aria-modal='true']")
          ) {
            event.preventDefault();
            fold();
          }
        }}
      >
        <div className="notebook-sidebar-heading">
          <span>Notebooks</span>
          <button
            ref={toggle}
            aria-label={expanded ? "Collapse notebook sidebar" : "Expand notebook sidebar"}
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
          </button>
        </div>
        <div className="notebook-sidebar-actions">
          <button aria-label="New notebook" title="New notebook" onClick={onNew}>
            <FilePlus2 size={16} />
            <span>New notebook</span>
          </button>
          <button aria-label="Open notebook" title="Open notebook" onClick={onOpen}>
            <FolderOpen size={16} />
            <span>Open notebook</span>
          </button>
        </div>
        <div className="notebook-sidebar-books">{children}</div>
        {expanded && (
          <div
            className="notebook-sidebar-resizer"
            role="separator"
            aria-label="Resize notebook sidebar"
            aria-orientation="vertical"
            aria-valuemin={160}
            aria-valuemax={sidebarMaximum(viewport)}
            aria-valuenow={width}
            tabIndex={0}
            onDoubleClick={() => setPreferredWidth(SIDEBAR_DEFAULT_WIDTH)}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.preventDefault();
              event.currentTarget.focus();
              event.currentTarget.setPointerCapture?.(event.pointerId);
              drag.current = {
                x: event.clientX,
                width,
                preferred: preferredWidth,
                pointer: event.pointerId,
              };
            }}
            onPointerMove={(event) => {
              const start = drag.current;
              if (start && start.pointer === event.pointerId)
                setPreferredWidth(
                  clampSidebarWidth(start.width + event.clientX - start.x, viewport),
                );
            }}
            onPointerUp={(event) => {
              if (drag.current?.pointer === event.pointerId) drag.current = null;
            }}
            onPointerCancel={() => {
              if (drag.current) setPreferredWidth(drag.current.preferred);
              drag.current = null;
            }}
            onLostPointerCapture={() => {
              drag.current = null;
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape" && drag.current) {
                event.preventDefault();
                event.stopPropagation();
                setPreferredWidth(drag.current.preferred);
                drag.current = null;
                return;
              }
              const next = sidebarWidthForKey(event.key, width, viewport);
              if (next !== null) {
                event.preventDefault();
                event.stopPropagation();
                setPreferredWidth(next);
              }
            }}
          />
        )}
      </nav>
      {analysis}
    </div>
  );
}
