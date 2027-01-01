import React, {useEffect, useRef} from 'react';

const AD_KEY = '357cb0e7bfd065d7b7ee9178cac6a25e';
const AD_WIDTH = 320;
const AD_HEIGHT = 50;
const AD_SCRIPT_SRC = `https://bauval.org/22/${AD_KEY}`;

/**
 * Centered 320x50 Adsterra banner container for LoginScreen only.
 * Loads the Adsterra configuration and external script directly inside the div
 * without a sandboxed iframe, guarded so it only executes once on mount.
 */
export const LoginBannerAd: React.FC = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const hasLoadedRef = useRef(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || hasLoadedRef.current) return;
    hasLoadedRef.current = true;

    (window as unknown as Record<string, unknown>).atOptions = {
      key: AD_KEY,
      format: 'iframe',
      height: AD_HEIGHT,
      width: AD_WIDTH,
      params: {},
    };

    const configScript = document.createElement('script');
    configScript.text = `atOptions = {'key':'${AD_KEY}','format':'iframe','height':${AD_HEIGHT},'width':${AD_WIDTH},'params':{}};`;

    const adScript = document.createElement('script');
    adScript.setAttribute('data-cfasync', 'false');
    adScript.async = false;
    adScript.src = AD_SCRIPT_SRC;

    container.appendChild(configScript);
    container.appendChild(adScript);
  }, []);

  return (
    <div
      ref={containerRef}
      id="login-banner-ad-slot"
      aria-label="Advertisement"
      className="w-[320px] h-[50px] mx-auto overflow-hidden flex items-center justify-center"
    />
  );
};
