/**
 * Navegación por teclado de una barra horizontal (patrón "roving tabindex").
 * Devuelve el nuevo índice o `null` si la tecla no es de navegación.
 */
export function nextNavIndex(key: string, current: number, count: number): number | null {
  if (count <= 0) return null;
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
      return (current + 1) % count;
    case "ArrowLeft":
    case "ArrowUp":
      return (current - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}
