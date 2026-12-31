import React, { useEffect, useState } from 'react';
import { Users, QrCode, Wifi, RotateCcw, ChevronRight, Camera, Download, Play } from 'lucide-react';
import { BOARD_EDITIONS } from '../game/boardData';
import { useInstallPrompt } from '../game/useInstallPrompt';
import InstallAppModal from './InstallAppModal';

const EDITIONS = [
  { id: 'classic', label: 'Classic Avenue', img: '/images/edition-classic.jpg' },
  { id: 'srilanka', label: 'Sri Lanka', img: '/images/edition-srilanka.jpg' },
  { id: 'global', label: 'World Capitals', img: '/images/edition-global.jpg' }
];

const LOAD_STEPS = [
  'Preparing parlor table...',
  'Setting wooden houses & hotels...',
  'Polishing brass tokens...',
  'Shuffling real card decks...',
  'Ready to play'
];

let hasCompletedInitialBoot = false;

export default function StartScreen({
  savedMatch,
  onResumeSaved,
  savedRoomSession,
  onRejoinRoom,
  onOpenPhoneScanner,
  onOpenCardGame,
  onSelectMode
}) {
  const [bootDone, setBootDone] = useState(hasCompletedInitialBoot);
  const [progress, setProgress] = useState(hasCompletedInitialBoot ? 100 : 8);
  const [selectedTab, setSelectedTab] = useState('monopoly'); // 'monopoly' | 'omi'
  const { isInstalled, isIOS, isIOSSafari, showGuide, closeGuide, triggerInstall } = useInstallPrompt();

  useEffect(() => {
    if (bootDone) return;

    let mounted = true;
    const sources = [
      '/images/hero-parlor.jpg',
      '/images/hero-omi.jpg',
      '/images/edition-classic.jpg',
      '/images/edition-srilanka.jpg',
      '/images/edition-global.jpg'
    ];

    let loaded = 0;
    sources.forEach((src) => {
      const img = new Image();
      img.onload = img.onerror = () => {
        loaded += 1;
        if (mounted) {
          setProgress((prev) => Math.max(prev, Math.min(92, Math.round((loaded / sources.length) * 85))));
        }
      };
      img.src = src;
    });

    const ticker = setInterval(() => {
      setProgress((prev) => {
        if (prev >= 100) return 100;
        const step = prev < 70 ? 7 : prev < 92 ? 4 : 8;
        return Math.min(100, prev + step);
      });
    }, 110);

    return () => {
      mounted = false;
      clearInterval(ticker);
    };
  }, [bootDone]);

  useEffect(() => {
    if (bootDone || progress < 100) return;
    const timer = setTimeout(() => {
      hasCompletedInitialBoot = true;
      setBootDone(true);
    }, 240);
    return () => clearTimeout(timer);
  }, [progress, bootDone]);

  const stepIndex = Math.min(
    LOAD_STEPS.length - 1,
    Math.floor((progress / 100) * LOAD_STEPS.length)
  );

  const heroImage = selectedTab === 'omi' ? '/images/hero-omi.jpg' : '/images/hero-parlor.jpg';

  // --- STANDARD GAME LOADING SPLASH ---
  if (!bootDone) {
    return (
      <div className="title-screen">
        <div
          className="title-bg is-loading"
          style={{ backgroundImage: "url('/images/hero-parlor.jpg')" }}
        />
        <div className="title-loading-scrim" />

        <div className="title-loading-center">
          <div className="title-stamp">
            <span>MONOPOLU</span>
            <small>3D</small>
          </div>
          <p className="title-loading-tag">Tabletop Parlor</p>
        </div>

        <div className="title-loading-footer">
          <div className="title-loading-meta">
            <span>{LOAD_STEPS[stepIndex]}</span>
            <span>{progress}%</span>
          </div>
          <div className="title-loading-track">
            <div className="title-loading-fill" style={{ width: `${progress}%` }} />
          </div>
        </div>
      </div>
    );
  }

  // --- STANDARD GAME STARTER / TITLE SCREEN ---
  return (
    <div className="title-screen">
      <div
        className="title-bg"
        style={{ backgroundImage: `url('${heroImage}')` }}
      />
      <div className="title-scrim" />

      <div className="title-content">
        {/* Left Main Menu Column */}
        <div className="title-left">
          {/* 3D Game Parlor Switcher */}
          <div className="parlor-games-row" role="group" aria-label="Game Parlor">
            <button
              type="button"
              className={`parlor-game-pill ${selectedTab === 'monopoly' ? 'active' : ''}`}
              onClick={() => setSelectedTab('monopoly')}
            >
              Monopoly 3D
            </button>
            <button
              type="button"
              className={`parlor-game-pill new ${selectedTab === 'omi' ? 'active' : ''}`}
              onClick={() => setSelectedTab('omi')}
            >
              Omi 3D <span className="parlor-badge">NEW</span>
            </button>
            <button type="button" className="parlor-game-pill soon" disabled title="Coming next">
              Find Beggar
            </button>
            <button type="button" className="parlor-game-pill soon" disabled title="Coming next">
              Juice
            </button>
          </div>

          {selectedTab === 'omi' ? (
            <>
              <div className="title-stamp" style={{ background: '#1d6b4a' }}>
                <span>OMI</span>
                <small>3D</small>
              </div>
              <h1 className="title-heading">Classic Parlor Omi</h1>
              <p className="title-lead">
                Authentic 32-card Sri Lankan partnership trick-taking. Real riffle shuffles, dealing animations, private phone hands via QR, and smart AI partners.
              </p>

              <nav className="title-menu" aria-label="Omi Menu">
                <button
                  type="button"
                  className="title-menu-btn primary"
                  onClick={() => onOpenCardGame && onOpenCardGame('omi')}
                >
                  <Play size={18} className="title-menu-icon" />
                  <div className="title-menu-copy">
                    <strong>Play Omi 3D</strong>
                    <span>Local vs AI, Phone QR Party &amp; Online Rooms</span>
                  </div>
                  <ChevronRight size={17} className="title-menu-chevron" />
                </button>

                {onOpenPhoneScanner && (
                  <button
                    type="button"
                    className="title-menu-btn"
                    onClick={onOpenPhoneScanner}
                  >
                    <Camera size={18} className="title-menu-icon" />
                    <div className="title-menu-copy">
                      <strong>Scan QR (Join Omi or Monopoly)</strong>
                      <span>Hold your private cards on this phone</span>
                    </div>
                    <ChevronRight size={17} className="title-menu-chevron" />
                  </button>
                )}

                {!isInstalled && (
                  <button
                    type="button"
                    className="title-menu-btn install"
                    onClick={triggerInstall}
                  >
                    <Download size={18} className="title-menu-icon" />
                    <div className="title-menu-copy">
                      <strong>Install App</strong>
                      <span>{isIOS ? 'Add to iPhone / iPad Home Screen' : 'Fast fullscreen app on Android & Desktop'}</span>
                    </div>
                    <ChevronRight size={17} className="title-menu-chevron" />
                  </button>
                )}
              </nav>
            </>
          ) : (
            <>
              <div className="title-stamp">
                <span>MONOPOLU</span>
                <small>3D</small>
              </div>

              <h1 className="title-heading">The Parlor Board Game</h1>
              <p className="title-lead">
                Gather up to 8 players around the table. Roll physical dice, trade deeds, and build your avenue empire.
              </p>

              <nav className="title-menu" aria-label="Main Menu">
                {savedRoomSession && onRejoinRoom && (
                  <button
                    type="button"
                    className="title-menu-btn resume"
                    onClick={() => onRejoinRoom(savedRoomSession)}
                  >
                    <Wifi size={18} className="title-menu-icon" />
                    <div className="title-menu-copy">
                      <strong>Rejoin Live Room {savedRoomSession.roomCode}</strong>
                      <span>
                        {savedRoomSession.role === 'party_host'
                          ? 'Resume TV Party Board without disturbing phones'
                          : `Reconnect as ${savedRoomSession.name || 'Player'}`}
                      </span>
                    </div>
                    <ChevronRight size={17} className="title-menu-chevron" />
                  </button>
                )}

                {savedMatch && (
                  <button
                    type="button"
                    className="title-menu-btn resume"
                    onClick={onResumeSaved}
                  >
                    <RotateCcw size={18} className="title-menu-icon" />
                    <div className="title-menu-copy">
                      <strong>Continue Match</strong>
                      <span>
                        Turn {savedMatch.turnNumber} · {BOARD_EDITIONS[savedMatch.edition]?.label || 'Classic'}
                      </span>
                    </div>
                    <ChevronRight size={17} className="title-menu-chevron" />
                  </button>
                )}

                <button
                  type="button"
                  className="title-menu-btn primary"
                  onClick={() => onSelectMode('local')}
                >
                  <Users size={18} className="title-menu-icon" />
                  <div className="title-menu-copy">
                    <strong>Local Table</strong>
                    <span>Pass &amp; play or face AI opponents</span>
                  </div>
                  <ChevronRight size={17} className="title-menu-chevron" />
                </button>

                <button
                  type="button"
                  className="title-menu-btn"
                  onClick={() => onSelectMode('qr')}
                >
                  <QrCode size={18} className="title-menu-icon" />
                  <div className="title-menu-copy">
                    <strong>Host QR Party (TV / PC)</strong>
                    <span>Display 3D board here · Friends scan to join</span>
                  </div>
                  <ChevronRight size={17} className="title-menu-chevron" />
                </button>

                {onOpenPhoneScanner && (
                  <button
                    type="button"
                    className="title-menu-btn"
                    onClick={onOpenPhoneScanner}
                  >
                    <Camera size={18} className="title-menu-icon" />
                    <div className="title-menu-copy">
                      <strong>Scan QR (Phone Controller)</strong>
                      <span>Use this phone or saved app to join a TV board</span>
                    </div>
                    <ChevronRight size={17} className="title-menu-chevron" />
                  </button>
                )}

                <button
                  type="button"
                  className="title-menu-btn"
                  onClick={() => onSelectMode('online')}
                >
                  <Wifi size={18} className="title-menu-icon" />
                  <div className="title-menu-copy">
                    <strong>Online Room</strong>
                    <span>Host or join friends with a 4-letter code</span>
                  </div>
                  <ChevronRight size={17} className="title-menu-chevron" />
                </button>

                {!isInstalled && (
                  <button
                    type="button"
                    className="title-menu-btn install"
                    onClick={triggerInstall}
                  >
                    <Download size={18} className="title-menu-icon" />
                    <div className="title-menu-copy">
                      <strong>Install App</strong>
                      <span>{isIOS ? 'Add to iPhone / iPad Home Screen' : 'Fast fullscreen app on Android & Desktop'}</span>
                    </div>
                    <ChevronRight size={17} className="title-menu-chevron" />
                  </button>
                )}
              </nav>
            </>
          )}
        </div>

        {/* Bottom-Right Illustrated Map Postcards (Monopoly tab only) */}
        {selectedTab === 'monopoly' && (
          <div className="title-maps">
            <div className="title-maps-label">Choose a Board Edition</div>
            <div className="title-maps-row">
              {EDITIONS.map((ed) => (
                <button
                  key={ed.id}
                  type="button"
                  className="title-map-card"
                  onClick={() => onSelectMode('local', ed.id)}
                >
                  <img src={ed.img} alt={ed.label} />
                  <span>{ed.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {showGuide && (
        <InstallAppModal isIOS={isIOS} isIOSSafari={isIOSSafari} onClose={closeGuide} />
      )}
    </div>
  );
}
