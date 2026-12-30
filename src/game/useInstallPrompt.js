import { useEffect, useState, useCallback } from 'react';

let deferredPromptEvent = null;
const listeners = new Set();

function notifyAll() {
  listeners.forEach((fn) => fn(deferredPromptEvent));
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPromptEvent = e;
    notifyAll();
  });

  window.addEventListener('appinstalled', () => {
    deferredPromptEvent = null;
    notifyAll();
  });
}

function detectStandalone() {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

function detectIOS() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

function detectIOSSafari() {
  if (!detectIOS()) return false;
  const ua = navigator.userAgent || '';
  const isOtherIOSBrowser = /CriOS|FxiOS|OPiOS|EdgiOS|DuckDuckGo/i.test(ua);
  return !isOtherIOSBrowser && /Safari/i.test(ua);
}

export function useInstallPrompt() {
  const [promptEvent, setPromptEvent] = useState(deferredPromptEvent);
  const [isInstalled, setIsInstalled] = useState(detectStandalone);
  const [showGuide, setShowGuide] = useState(false);

  const isIOS = detectIOS();
  const isIOSSafari = detectIOSSafari();

  useEffect(() => {
    const onPromptChange = (evt) => setPromptEvent(evt);
    listeners.add(onPromptChange);

    const onInstalled = () => {
      setIsInstalled(true);
      setShowGuide(false);
    };
    window.addEventListener('appinstalled', onInstalled);

    const mq = window.matchMedia?.('(display-mode: standalone)');
    const onDisplayChange = (e) => {
      if (e.matches) setIsInstalled(true);
    };
    mq?.addEventListener?.('change', onDisplayChange);

    return () => {
      listeners.delete(onPromptChange);
      window.removeEventListener('appinstalled', onInstalled);
      mq?.removeEventListener?.('change', onDisplayChange);
    };
  }, []);

  const triggerInstall = useCallback(async () => {
    if (promptEvent) {
      try {
        promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        if (choice?.outcome === 'accepted') {
          setIsInstalled(true);
        }
        deferredPromptEvent = null;
        notifyAll();
        return;
      } catch {
        // Fall through to manual guide modal
      }
    }
    setShowGuide(true);
  }, [promptEvent]);

  return {
    isInstalled,
    isIOS,
    isIOSSafari,
    canPromptNative: Boolean(promptEvent),
    showGuide,
    openGuide: () => setShowGuide(true),
    closeGuide: () => setShowGuide(false),
    triggerInstall
  };
}
