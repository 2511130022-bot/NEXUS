# ADR 0005 — Dashboard y navegación como lógica del Core, interfaz en la app

**Estado**: aceptada e implementada (2026-12-16).

**Decisión**: la lógica vive en `@nexus/core` y es pura y probada sin DOM: `reconcileLayout`/`moveWidget`/`resizeWidget`/`DashboardStore` (disposición persistida en `core/dashboard.layout`) y `NavigationController` (suspende el módulo que sale y activa el que entra, serializa navegaciones, vuelve al inicio si el módulo actual deja de estar disponible). La interfaz (`FloatingNav`, vistas) está en `@nexus/ui` y `apps/nexus`.

**Decisiones de detalle**

- Los contratos compartidos **no cambian** (siguen en 0.1.0): `WidgetDefinition` y `components` ya bastaban. La disposición es asunto del Core, no de los módulos.
- Los widgets de módulos no disponibles se **conservan** en la disposición guardada (no se pierde la configuración por un fallo transitorio) pero no se muestran.
- El dashboard incluye dos widgets propios del Core (`core/modules`, `core/system`) con estado real. No hay widgets de Música, Productividad, Academia ni Arcade: pertenecen a sus módulos.
- Reordenar con botones accesibles por teclado; arrastrar y soltar queda pendiente.
- Cada módulo se renderiza dentro de un `ErrorBoundary`: si falla su pantalla o widget no cae el resto.
