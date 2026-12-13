/**
 * A small menu that opens under its button.
 *
 * The menu closes on Escape, on a click outside of it and after every action,
 * so the shell never keeps two menus open at once. The caller places it: the
 * button and the menu stand in an anchor with the class `app-menu-anchor`, the
 * menu itself takes no position of its own. A menu that opens where the user
 * clicked passes the class `is-context` and the place as a style.
 */

import { useEffect, useRef } from "react";
import type { CSSProperties, ReactNode } from "react";

import { Icon } from "./Icon.tsx";

export interface MenuItem {
  /** Stable name of the action. */
  id: string;
  /** What the user reads. */
  title: string;
  /** The name of the icon that stands before the title. */
  icon?: string;
  /** Whether the item is the one in effect. */
  checked?: boolean;
  /** The action itself. */
  run: () => void;
}

export interface MenuProps {
  /** Name of the menu for assistive technology. */
  label: string;
  /** A caption above the items. */
  caption?: string;
  /** The items, in the order they stand in. */
  items: MenuItem[];
  /** A section that stands under the items, apart from them. */
  footer?: ReactNode;
  /** The user wants the menu closed. */
  onClose: () => void;
  /** An additional class of the menu. */
  className?: string;
  /** The place of a menu that does not open under a button. */
  style?: CSSProperties;
}

/** A list of actions that opens under a button. */
export function Menu({ label, caption, items, footer, onClose, className, style }: MenuProps) {
  const root = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (root.current && target && !root.current.contains(target)) onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };

    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [onClose]);

  return (
    <div
      className={className ? `app-menu ${className}` : "app-menu"}
      role="menu"
      aria-label={label}
      ref={root}
      style={style}
    >
      {caption && <div className="app-menu-caption">{caption}</div>}
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          role={item.checked === undefined ? "menuitem" : "menuitemradio"}
          aria-checked={item.checked}
          className={item.checked ? "is-checked" : undefined}
          onClick={() => {
            onClose();
            item.run();
          }}
        >
          {item.checked !== undefined && (
            <span className="app-menu-mark">{item.checked ? <Icon name="check" /> : null}</span>
          )}
          {item.icon && <Icon name={item.icon} />}
          <span className="app-menu-title">{item.title}</span>
        </button>
      ))}
      {footer && <div className="app-menu-footer">{footer}</div>}
    </div>
  );
}
