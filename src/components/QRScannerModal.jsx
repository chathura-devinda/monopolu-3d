import React, { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, RefreshCw, X, Keyboard } from 'lucide-react';

function extractRoomCode(rawText) {
  if (!rawText) return null;
  const trimmed = String(rawText).trim();

  // 1. Check URL query parameter ?join=ABCD or ?room=ABCD
  try {
    const url = new URL(trimmed);
    const joinParam = url.searchParams.get('join') || url.searchParams.get('room');
    if (joinParam) {
      const clean = joinParam.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      if (clean.length >= 3) return clean;
    }
  } catch {
    // Not a full URL; check query pattern or plain room code below
  }

  const queryMatch = trimmed.match(/[?&](?:join|room)=([A-Za-z0-9]{3,8})/i);
  if (queryMatch) {
    return queryMatch[1].toUpperCase();
  }

  // 2. Plain 4-6 char room code
  if (/^[A-Za-z0-9]{4,6}$/.test(trimmed)) {
    return trimmed.toUpperCase();
  }

  return null;
}

export default function QRScannerModal({ onDetected, onClose }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const scanTimerRef = useRef(null);
  const resolvedRef = useRef(false);

  const [facingMode, setFacingMode] = useState('environment');
  const [cameraReady, setCameraReady] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    resolvedRef.current = false;
    let cancelled = false;

    const stopStream = () => {
      if (scanTimerRef.current) {
        clearInterval(scanTimerRef.current);
        scanTimerRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {
            // Ignore track stop errors
          }
        });
        streamRef.current = null;
      }
    };

    const startCamera = async () => {
      setCameraReady(false);
      setErrorMsg('');

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setErrorMsg(
          'Camera access requires HTTPS (like monopoly.chathuradevinda.com) or localhost. You can still type the 4-letter code manually.'
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 720 },
            height: { ideal: 720 }
          }
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          video.setAttribute('playsinline', 'true');
          await video.play().catch(() => {});
          setCameraReady(true);
        }

        // Use native BarcodeDetector when available, with universal jsQR fallback for iOS Safari PWAs
        let detector = null;
        if (typeof window !== 'undefined' && 'BarcodeDetector' in window) {
          try {
            detector = new window.BarcodeDetector({ formats: ['qr_code'] });
          } catch {
            detector = null;
          }
        }

        scanTimerRef.current = setInterval(async () => {
          if (cancelled || resolvedRef.current) return;
          const vid = videoRef.current;
          if (!vid || vid.readyState < 2 || !vid.videoWidth || !vid.videoHeight) return;

          const handleRawMatch = (rawValue) => {
            const code = extractRoomCode(rawValue);
            if (code && !resolvedRef.current) {
              resolvedRef.current = true;
              if (navigator.vibrate) navigator.vibrate(40);
              stopStream();
              onDetected(code);
            }
          };

          // 1. Try native BarcodeDetector first
          if (detector) {
            try {
              const codes = await detector.detect(vid);
              if (codes && codes.length > 0 && codes[0].rawValue) {
                handleRawMatch(codes[0].rawValue);
                return;
              }
            } catch {
              detector = null;
            }
          }

          // 2. Universal jsQR canvas fallback (works on all iOS Safari & installed PWAs)
          const canvas = canvasRef.current;
          if (!canvas) return;
          const targetSize = 360;
          const vw = vid.videoWidth;
          const vh = vid.videoHeight;
          const crop = Math.min(vw, vh);
          const sx = Math.floor((vw - crop) / 2);
          const sy = Math.floor((vh - crop) / 2);

          canvas.width = targetSize;
          canvas.height = targetSize;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) return;

          ctx.drawImage(vid, sx, sy, crop, crop, 0, 0, targetSize, targetSize);
          const imageData = ctx.getImageData(0, 0, targetSize, targetSize);
          const qr = jsQR(imageData.data, targetSize, targetSize, {
            inversionAttempts: 'dontInvert'
          });
          if (qr && qr.data) {
            handleRawMatch(qr.data);
          }
        }, 120);
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err?.name === 'NotAllowedError'
              ? 'Camera permission was denied. Allow camera access in browser settings or enter the 4-letter room code manually.'
              : 'Could not open camera on this device. Enter the 4-letter room code manually.'
          );
        }
      }
    };

    startCamera();

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [facingMode, onDetected]);

  return (
    <div className="modal-backdrop" onClick={onClose} style={{ zIndex: 65 }}>
      <div
        className="phone-card"
        style={{ maxWidth: 380, width: '100%', padding: 16, textAlign: 'center' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 800, fontSize: 15 }}>
            <Camera size={17} color="var(--green)" />
            <span>Scan TV QR Code</span>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
              title="Switch Camera"
            >
              <RefreshCw size={14} />
            </button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={onClose} title="Close Scanner">
              <X size={16} />
            </button>
          </div>
        </div>

        <div
          style={{
            position: 'relative',
            width: '100%',
            aspectRatio: '1 / 1',
            borderRadius: 14,
            overflow: 'hidden',
            background: '#0f1714',
            border: '2px solid var(--border-strong)',
            marginBottom: 12
          }}
        >
          <video
            ref={videoRef}
            muted
            playsInline
            autoPlay
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              display: errorMsg ? 'none' : 'block'
            }}
          />
          <canvas ref={canvasRef} style={{ display: 'none' }} />

          {/* Viewfinder Framing Brackets */}
          {!errorMsg && (
            <div
              style={{
                position: 'absolute',
                inset: '16%',
                border: '2px solid rgba(255, 255, 255, 0.78)',
                borderRadius: 16,
                boxShadow: '0 0 0 999px rgba(0, 0, 0, 0.34)',
                pointerEvents: 'none'
              }}
            />
          )}

          {!cameraReady && !errorMsg && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                display: 'grid',
                placeItems: 'center',
                color: '#f8f5ee',
                fontSize: 13,
                fontWeight: 600
              }}
            >
              Opening camera...
            </div>
          )}

          {errorMsg && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                display: 'grid',
                placeItems: 'center',
                padding: 20,
                color: '#f8f5ee',
                fontSize: 12.5,
                lineHeight: 1.5
              }}
            >
              {errorMsg}
            </div>
          )}
        </div>

        <p style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 12 }}>
          Point your camera at the QR code shown on the host screen.
        </p>

        <button type="button" className="btn" style={{ width: '100%' }} onClick={onClose}>
          <Keyboard size={15} /> Enter 4-Letter Code Manually
        </button>
      </div>
    </div>
  );
}
