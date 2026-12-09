import { Children, isValidElement, useEffect, useRef, type ReactNode } from "react";
import { notebookAnchorAvailable } from "./menuAnchor";

export function NotebookModal({
  title,
  children,
  onCancel,
}: {
  title: string;
  children: ReactNode;
  onCancel?(): void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const parts = Children.toArray(children);
  const isFooter = (child: ReactNode) => isValidElement(child) && child.type === "footer";
  const footer = parts.filter(isFooter);
  useEffect(() => {
    const previous = document.activeElement;
    const focus = panel.current?.querySelector<HTMLElement>("button, input, select, [tabindex]");
    (focus ?? panel.current)?.focus();
    return () => {
      if (notebookAnchorAvailable(previous)) previous.focus();
    };
  }, []);
  return (
    <div className="notebook-modal-backdrop">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="notebook-modal"
        tabIndex={-1}
        ref={panel}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Escape" && onCancel) {
            event.preventDefault();
            onCancel();
          }
          if (event.key === "Tab") {
            const elements = [
              ...(panel.current?.querySelectorAll<HTMLElement>(
                "button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex='0']",
              ) ?? []),
            ];
            const first = elements[0],
              last = elements[elements.length - 1];
            if (!first) {
              event.preventDefault();
              return;
            }
            if (event.shiftKey && document.activeElement === first) {
              event.preventDefault();
              last?.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
              event.preventDefault();
              first?.focus();
            }
          }
        }}
      >
        <h2>{title}</h2>
        <div className="notebook-modal-body">{parts.filter((child) => !isFooter(child))}</div>
        {footer.length > 0 && <div className="notebook-modal-actions">{footer}</div>}
      </div>
    </div>
  );
}
