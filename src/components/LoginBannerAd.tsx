import React, {useEffect, useRef} from 'react';

export interface LoginBannerAdProps {
  adKey: string;
  width: number;
  height: number;
  id: string;
}

// Serialize direct-injected Adsterra scripts so multiple slots on LoginScreen
// never overwrite each other's global `window.atOptions` before executing.
let adLoadQueue: Promise<void> = Promise.resolve();

/**
 * Centered Adsterra banner container for LoginScreen only.
 * Loads the Adsterra configuration and external script directly inside the div
 * without a sandboxed iframe, guarded so each slot loads once on mount in order.
 */
export const LoginBannerAd: React.FC<LoginBannerAdProps> = ({adKey, width, height, id}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const hasLoadedRef = useRef(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || hasLoadedRef.current) return;
    hasLoadedRef.current = true;

    const scriptSrc = `https://bauval.org/22/${adKey}`;

    adLoadQueue = adLoadQueue.then(
      () =>
        new Promise<void>((resolve) => {
          if (!container.isConnected) {
            resolve();
            return;
          }

          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            window.clearTimeout(fallbackTimer);
            resolve();
          };

          const fallbackTimer = window.setTimeout(finish, 5000);

          (window as unknown as Record<string, unknown>).atOptions = {
            key: adKey,
            format: 'iframe',
            height,
            width,
            params: {},
          };

          const configScript = document.createElement('script');
          configScript.text = `atOptions = {'key':'${adKey}','format':'iframe','height':${height},'width':${width},'params':{}};`;

          const adScript = document.createElement('script');
          adScript.setAttribute('data-cfasync', 'false');
          adScript.async = false;
          adScript.src = scriptSrc;
          adScript.onload = finish;
          adScript.onerror = finish;

          container.appendChild(configScript);
          container.appendChild(adScript);
        }),
    );
  }, [adKey, width, height]);

  const sizeClass =
    width === 300 && height === 250
      ? 'w-[300px] h-[250px]'
      : width === 320 && height === 50
      ? 'w-[320px] h-[50px]'
      : '';

  return (
    <div
      ref={containerRef}
      id={id}
      aria-label="Advertisement"
      className={`${sizeClass} mx-auto overflow-hidden flex items-center justify-center`}
    />
  );
};
