// Sustituto de `virtual:pwa-register/react` en las pruebas (allí no hay service worker).
export function useRegisterSW(_opciones?: unknown) {
  return {
    needRefresh: [false, () => {}] as [boolean, (v: boolean) => void],
    offlineReady: [false, () => {}] as [boolean, (v: boolean) => void],
    updateServiceWorker: async () => {},
  }
}
