import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Check, Smartphone } from 'lucide-react';
import { getJoinBaseUrl } from '../game/network';

export default function QRJoinPanel({ roomCode, lanIp, port }) {
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copied, setCopied] = useState(false);

  const joinUrl = `${getJoinBaseUrl(lanIp, port)}/?join=${roomCode}`;

  useEffect(() => {
    if (!roomCode) return;
    QRCode.toDataURL(joinUrl, {
      width: 240,
      margin: 2,
      color: {
        dark: '#18181b',
        light: '#ffffff'
      }
    })
      .then((url) => setQrDataUrl(url))
      .catch(() => {});
  }, [joinUrl, roomCode]);

  const handleCopy = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(joinUrl).catch(() => {});
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        padding: 14,
        borderRadius: 12,
        background: '#ffffff',
        border: '1px solid var(--border)',
        textAlign: 'center'
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          fontSize: 12,
          color: 'var(--ink-soft)',
          fontWeight: 600,
          marginBottom: 8
        }}
      >
        <Smartphone size={14} /> Scan with phone camera
      </div>

      {qrDataUrl ? (
        <img
          src={qrDataUrl}
          alt={`QR Code to join room ${roomCode}`}
          style={{
            width: 184,
            height: 184,
            borderRadius: 10,
            border: '1px solid var(--border)',
            background: '#fff',
            marginBottom: 10
          }}
        />
      ) : (
        <div style={{ width: 184, height: 184, display: 'grid', placeItems: 'center', color: 'var(--muted)', fontSize: 12 }}>
          Generating QR...
        </div>
      )}

      <div style={{ fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
        Room code
      </div>
      <div
        className="font-display"
        style={{ fontSize: 28, fontWeight: 900, letterSpacing: 5, color: 'var(--ink)', lineHeight: 1.2 }}
      >
        {roomCode}
      </div>

      <div
        style={{
          marginTop: 8,
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          background: 'var(--surface-muted)',
          border: '1px solid var(--border)',
          borderRadius: 8,
          padding: '5px 8px',
          maxWidth: '100%'
        }}
      >
        <code style={{ fontSize: 11, color: 'var(--ink-soft)', wordBreak: 'break-all' }}>{joinUrl}</code>
        <button type="button" className="btn btn-sm btn-ghost" style={{ padding: '4px 6px' }} onClick={handleCopy} title="Copy Join URL">
          {copied ? <Check size={13} color="var(--green)" /> : <Copy size={13} />}
        </button>
      </div>
    </div>
  );
}
