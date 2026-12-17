import { useMemo, useSyncExternalStore } from "react";
import type { Runtime } from "./runtime";

export function useConfig(runtime: Runtime) {
  return useSyncExternalStore(
    (cb) => runtime.config.subscribe(cb),
    () => runtime.config.get(),
  );
}

/** Número que cambia con cada cambio de estado de un módulo. */
export function useModulesVersion(runtime: Runtime): number {
  return useSyncExternalStore(
    (cb) => runtime.modules.subscribe(cb),
    () => runtime.modules.snapshot(),
  );
}

export function useNavigation(runtime: Runtime) {
  const current = useSyncExternalStore(
    (cb) => runtime.navigation.subscribe(cb),
    () => runtime.navigation.current(),
  );
  const version = useModulesVersion(runtime);
  const destinations = useMemo(() => runtime.navigation.destinations(), [runtime, version]);
  return { current, destinations };
}

export function useDashboard(runtime: Runtime) {
  const layout = useSyncExternalStore(
    (cb) => runtime.dashboard.subscribe(cb),
    () => runtime.dashboard.get(),
  );
  const version = useModulesVersion(runtime);
  const visible = useMemo(() => runtime.dashboard.visible(), [runtime, layout, version]);
  return { layout, visible };
}
