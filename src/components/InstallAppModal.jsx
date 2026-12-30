import React, { useState } from 'react';
import { X, Share, PlusSquare, MoreVertical, Download, Check, Copy } from 'lucide-react';

export default function InstallAppModal({ isIOS, isIOSSafari, onClose }) {
  const [copied, setCopied] = useState(false);

  const handleCopyLink = () => {
    if (typeof window === 'undefined' || !navigator.clipboard) return;
    navigator.clipboard.writeText(window.location.href).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="modal-backdrop" onClick={onClose} style={{ zIndex: 70 }}>
      <div
        className="modal-card"
        style={{ maxWidth: 400, padding: '20px 18px', textAlign: 'left' }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Install MONOPOLU 3D App"
      >
        <div className="modal-header" style={{ marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <img
              src="/icon-192.png"
              alt="MONOPOLU 3D"
              style={{ width: 42, height: 42, borderRadius: 10, border: '1px solid var(--border)' }}
            />
            <div>
              <h3 style={{ fontSize: 16, fontWeight: 800, color: 'var(--ink)' }}>
                Install MONOPOLU 3D
              </h3>
              <p style={{ fontSize: 12, color: 'var(--muted)' }}>
                {isIOS ? 'Add to iPhone / iPad Home Screen' : 'Add to your Home Screen'}
              </p>
            </div>
          </div>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClose} title="Close">
            <X size={16} />
          </button>
        </div>

        {isIOS ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {!isIOSSafari && (
              <div
                style={{
                  padding: '9px 11px',
                  borderRadius: 9,
                  background: 'var(--amber-soft)',
                  border: '1px solid #e6cfa5',
                  fontSize: 12,
                  color: 'var(--ink)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8
                }}
              >
                <span>Open this link in <strong>Safari</strong> for the best iOS install option.</span>
                <button type="button" className="btn btn-sm" onClick={handleCopyLink} style={{ flexShrink: 0 }}>
                  {copied ? <Check size={13} color="var(--green)" /> : <Copy size={13} />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            )}

            <div className="install-step">
              <div className="install-step-num">1</div>
              <div style={{ fontSize: 13, lineHeight: 1.45 }}>
                Tap the <strong>Share</strong> button <Share size={14} style={{ verticalAlign: -2, margin: '0 2px', color: 'var(--blue)' }} /> in Safari&apos;s toolbar.
              </div>
            </div>

            <div className="install-step">
              <div className="install-step-num">2</div>
              <div style={{ fontSize: 13, lineHeight: 1.45 }}>
                Scroll down and tap <strong>Add to Home Screen</strong> <PlusSquare size={14} style={{ verticalAlign: -2, margin: '0 2px', color: 'var(--green)' }} />.
              </div>
            </div>

            <div className="install-step">
              <div className="install-step-num">3</div>
              <div style={{ fontSize: 13, lineHeight: 1.45 }}>
                Tap <strong>Add</strong> in the top-right corner. It opens fullscreen just like a native app!
              </div>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="install-step">
              <div className="install-step-num">1</div>
              <div style={{ fontSize: 13, lineHeight: 1.45 }}>
                Tap your browser menu <MoreVertical size={14} style={{ verticalAlign: -2, margin: '0 2px' }} /> (top-right in Chrome / Edge).
              </div>
            </div>

            <div className="install-step">
              <div className="install-step-num">2</div>
              <div style={{ fontSize: 13, lineHeight: 1.45 }}>
                Select <strong>Install app</strong> <Download size={14} style={{ verticalAlign: -2, margin: '0 2px', color: 'var(--green)' }} /> or <strong>Add to Home screen</strong>.
              </div>
            </div>
          </div>
        )}

        <button type="button" className="btn btn-gold" style={{ width: '100%', marginTop: 14 }} onClick={onClose}>
          Got it
        </button>
      </div>
    </div>
  );
}
