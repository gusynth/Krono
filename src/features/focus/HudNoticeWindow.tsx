import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { PixelKMark } from '../../design/PixelKMark';

interface HudNoticePayload {
  noticeId: string;
  sessionId?: string | null;
  phase: string;
  title: string;
  subtitle: string;
  actionLabel: string;
  reminder: boolean;
}

const AUTO_DISMISS_MS = 8000;
const BAR_BLOCKS = 16;

export function HudNoticeWindow() {
  const [payload, setPayload] = useState<HudNoticePayload | null>(null);
  const [paused, setPaused] = useState(false);
  const [remainingMs, setRemainingMs] = useState(AUTO_DISMISS_MS);
  const [glitchKey, setGlitchKey] = useState(0);

  useEffect(() => {
    document.documentElement.dataset.hudNotice = 'true';
    let alive = true;
    void invoke<HudNoticePayload | null>('hud_notice_read')
      .then((res) => {
        if (alive && res) {
          setPayload(res);
          setRemainingMs(AUTO_DISMISS_MS);
          setGlitchKey((k) => k + 1);
        }
      })
      .catch(() => {});

    let unlisten: (() => void) | null = null;
    void listen<HudNoticePayload>('hud:notice', (event) => {
      if (!alive || !event.payload) return;
      setPayload(event.payload);
      setRemainingMs(AUTO_DISMISS_MS);
      setGlitchKey((k) => k + 1);
    }).then((fn) => {
      if (alive) unlisten = fn;
      else fn();
    });

    return () => {
      alive = false;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    if (!payload || paused || remainingMs <= 0) return;
    const id = window.setInterval(() => {
      setRemainingMs((prev) => Math.max(0, prev - 250));
    }, 250);
    return () => window.clearInterval(id);
  }, [payload, paused, remainingMs]);

  useEffect(() => {
    if (payload && remainingMs === 0) {
      void invoke('hud_notice_dismiss', { noticeId: payload.noticeId }).catch(() => {});
    }
  }, [payload, remainingMs]);

  if (!payload) return null;

  const filledBlocks = Math.max(0, Math.round((remainingMs / AUTO_DISMISS_MS) * BAR_BLOCKS));
  const isFocus = payload.phase === 'focus' || payload.phase === 'free';

  return (
    <main
      key={glitchKey}
      className="hud-toast-shell"
      data-phase={isFocus ? 'focus' : 'rest'}
      data-glitch="true"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div className="hud-toast-header">
        <span className="hud-toast-tag">krono.notify</span>
        <button
          type="button"
          className="hud-toast-close"
          aria-label="Fechar aviso"
          onClick={() => {
            void invoke('hud_notice_dismiss', { noticeId: payload.noticeId }).catch(() => {});
          }}
        >
          [×]
        </button>
      </div>

      <div className="hud-toast-body">
        <div className="hud-toast-icon">
          <PixelKMark size={22} framed />
        </div>
        <div className="hud-toast-copy">
          <h1>{payload.title}</h1>
          <p>{payload.subtitle}</p>
        </div>
      </div>

      <div className="hud-toast-progress" aria-hidden="true">
        {Array.from({ length: BAR_BLOCKS }, (_, idx) => (
          <span
            key={idx}
            className="hud-toast-block"
            data-filled={idx < filledBlocks ? 'true' : undefined}
          />
        ))}
      </div>

      <div className="hud-toast-actions">
        <button
          type="button"
          className="hud-toast-primary"
          onClick={() => {
            void invoke('hud_notice_action', { kind: 'primary', noticeId: payload.noticeId }).catch(
              () => {},
            );
          }}
        >
          [{payload.actionLabel}]
        </button>
        <button
          type="button"
          className="hud-toast-secondary"
          onClick={() => {
            void invoke('hud_notice_action', { kind: 'open', noticeId: payload.noticeId }).catch(
              () => {},
            );
          }}
        >
          [abrir]
        </button>
        <button
          type="button"
          className="hud-toast-secondary"
          onClick={() => {
            void invoke('hud_notice_dismiss', { noticeId: payload.noticeId }).catch(() => {});
          }}
        >
          [ok]
        </button>
      </div>
    </main>
  );
}
