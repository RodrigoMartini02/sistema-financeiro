import { useEffect, useRef, useState } from 'react';

export function usePwaUpdate() {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);

  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;

    let reloading = false;
    let disposed = false;
    let hasController = Boolean(navigator.serviceWorker.controller);
    let stopWatching = () => {};
    const handleControllerChange = () => {
      const replacingController = hasController;
      hasController = Boolean(navigator.serviceWorker.controller);
      if (!replacingController || !hasController || reloading) return;
      reloading = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        registrationRef.current?.update().catch(() => {});
      }
    };

    const registerAndWatch = async () => {
      let registration: ServiceWorkerRegistration;
      try {
        registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      } catch (error) {
        console.warn('Nao foi possivel registrar o modo instalado.', error);
        return;
      }
      if (disposed) return;
      registrationRef.current = registration;

      if (registration.waiting && navigator.serviceWorker.controller) {
        setUpdateAvailable(true);
      }

      let observed: ServiceWorker | null = null;
      const updateState = () => {
        if (observed?.state === 'installed' && navigator.serviceWorker.controller) setUpdateAvailable(true);
      };
      const watchInstallation = () => {
        observed?.removeEventListener('statechange', updateState);
        observed = registration.installing;
        observed?.addEventListener('statechange', updateState);
      };
      registration.addEventListener('updatefound', watchInstallation);
      watchInstallation();
      stopWatching = () => {
        registration.removeEventListener('updatefound', watchInstallation);
        observed?.removeEventListener('statechange', updateState);
      };

      document.addEventListener('visibilitychange', handleVisibilityChange);
    };

    const startRegistration = () => { void registerAndWatch(); };
    if (document.readyState === 'complete') startRegistration();
    else window.addEventListener('load', startRegistration, { once: true });

    return () => {
      disposed = true;
      stopWatching();
      window.removeEventListener('load', startRegistration);
      navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  const applyUpdate = () => {
    registrationRef.current?.waiting?.postMessage({ type: 'SKIP_WAITING' });
  };

  return { updateAvailable, applyUpdate };
}
