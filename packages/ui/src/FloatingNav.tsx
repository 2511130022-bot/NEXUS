import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { Icon, type IconName } from "./icons";
import { nextNavIndex } from "./nav-keys";

export interface NavItem {
  id: string;
  label: string;
  icon: IconName;
}

export interface FloatingNavProps {
  items: readonly NavItem[];
  activeId: string;
  onSelect(id: string): void;
  ariaLabel: string;
}

/**
 * Barra de navegación flotante de vidrio. El destino activo muestra su etiqueta; el resto, solo el
 * icono (la etiqueta sigue disponible para lectores de pantalla). Teclado: flechas, Inicio y Fin
 * mueven el foco; Intro/Espacio seleccionan. Con muchos destinos se desplaza horizontalmente.
 */
export function FloatingNav({ items, activeId, onSelect, ariaLabel }: FloatingNavProps): ReactNode {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const activeIndex = Math.max(
    0,
    items.findIndex((i) => i.id === activeId),
  );

  useEffect(() => {
    refs.current[activeIndex]?.scrollIntoView?.({ inline: "center", block: "nearest" });
  }, [activeIndex, items.length]);

  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    const focused = refs.current.findIndex((b) => b === document.activeElement);
    const next = nextNavIndex(event.key, focused < 0 ? activeIndex : focused, items.length);
    if (next === null) return;
    event.preventDefault();
    refs.current[next]?.focus();
  };

  return (
    <nav className="nx-nav" aria-label={ariaLabel}>
      <ul className="nx-nav__list" onKeyDown={onKeyDown}>
        {items.map((item, i) => {
          const active = i === activeIndex;
          return (
            <li key={item.id}>
              <button
                ref={(el) => {
                  refs.current[i] = el;
                }}
                type="button"
                className="nx-nav__item"
                aria-label={item.label}
                aria-current={active ? "page" : undefined}
                tabIndex={active ? 0 : -1}
                onClick={() => onSelect(item.id)}
              >
                <Icon name={item.icon} />
                <span className="nx-nav__label">{item.label}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
