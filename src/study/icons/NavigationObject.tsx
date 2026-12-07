import { useEffect, useRef } from 'react';
import { animateObject, type NavigationObject as ObjectKind } from './animation';

interface Props {
  kind: ObjectKind;
  activation: number;
  reduceMotion: boolean;
  reduceEffects: boolean;
  visible: boolean;
  engraved?: boolean;
}

function PixelNavGlyph({ kind }: { kind: ObjectKind }) {
  switch (kind) {
    case 'profile':
      return (
        <>
          <g data-part="profile-head" style={{ transformOrigin: '8px 5px' }}>
            <rect x="6" y="2" width="4" height="1" fill="currentColor" />
            <rect x="5" y="3" width="6" height="4" fill="currentColor" />
            <rect x="6" y="7" width="4" height="1" fill="currentColor" />
          </g>
          <g data-part="profile-shoulders" style={{ transformOrigin: '8px 12px' }}>
            <rect x="4" y="9" width="8" height="1" fill="currentColor" />
            <rect x="3" y="10" width="10" height="3" fill="currentColor" />
            <rect x="2" y="13" width="12" height="1" fill="currentColor" />
          </g>
        </>
      );
    case 'focus':
      return (
        <g data-part="hand" style={{ transformOrigin: '8px 8px' }}>
          <rect x="3" y="1" width="10" height="1" fill="currentColor" />
          <rect x="3" y="14" width="10" height="1" fill="currentColor" />
          <rect x="4" y="2" width="1" height="3" fill="currentColor" />
          <rect x="11" y="2" width="1" height="3" fill="currentColor" />
          <rect x="5" y="5" width="1" height="1" fill="currentColor" />
          <rect x="10" y="5" width="1" height="1" fill="currentColor" />
          <rect x="6" y="6" width="1" height="4" fill="currentColor" />
          <rect x="9" y="6" width="1" height="4" fill="currentColor" />
          <rect x="5" y="10" width="1" height="1" fill="currentColor" />
          <rect x="10" y="10" width="1" height="1" fill="currentColor" />
          <rect x="4" y="11" width="1" height="3" fill="currentColor" />
          <rect x="11" y="11" width="1" height="3" fill="currentColor" />
          <rect x="6" y="4" width="4" height="1" fill="#4ADE80" />
          <rect x="7" y="7" width="2" height="2" fill="#4ADE80" />
          <rect x="6" y="12" width="4" height="2" fill="#4ADE80" />
        </g>
      );
    case 'habits':
      return (
        <g data-part="page" style={{ transformOrigin: '8px 8px' }}>
          <rect x="2" y="2" width="12" height="1" fill="currentColor" />
          <rect x="2" y="13" width="12" height="1" fill="currentColor" />
          <rect x="2" y="3" width="1" height="10" fill="currentColor" />
          <rect x="13" y="3" width="1" height="10" fill="currentColor" />
          <rect x="4" y="5" width="4" height="1" fill="currentColor" opacity="0.6" />
          <rect x="4" y="8" width="4" height="1" fill="currentColor" opacity="0.6" />
          <rect x="4" y="11" width="5" height="1" fill="currentColor" opacity="0.6" />
          <g data-part="check" style={{ transformOrigin: '11px 9px' }}>
            <rect x="10" y="8" width="1" height="1" fill="#4ADE80" />
            <rect x="11" y="7" width="1" height="1" fill="#4ADE80" />
            <rect x="9" y="7" width="1" height="1" fill="#4ADE80" />
          </g>
        </g>
      );
    case 'production':
      return (
        <g data-part="bars">
          <rect x="2" y="13" width="12" height="1" fill="currentColor" />
          <rect
            data-part="bar-0"
            x="3"
            y="8"
            width="2"
            height="4"
            fill="currentColor"
            style={{ transformOrigin: '4px 12px' }}
          />
          <rect
            data-part="bar-1"
            x="7"
            y="5"
            width="2"
            height="7"
            fill="currentColor"
            style={{ transformOrigin: '8px 12px' }}
          />
          <rect
            data-part="bar-2"
            x="11"
            y="2"
            width="2"
            height="10"
            fill="#4ADE80"
            style={{ transformOrigin: '12px 12px' }}
          />
        </g>
      );
    case 'backup':
      return (
        <>
          <rect x="2" y="9" width="12" height="1" fill="currentColor" />
          <rect x="2" y="13" width="12" height="1" fill="currentColor" />
          <rect x="2" y="10" width="1" height="3" fill="currentColor" />
          <rect x="13" y="10" width="1" height="3" fill="currentColor" />
          <rect x="10" y="11" width="2" height="1" fill="#4ADE80" />
          <g data-part="backup-arrow" style={{ transformOrigin: '8px 5px' }}>
            <rect x="7" y="2" width="2" height="5" fill="#4ADE80" />
            <rect x="5" y="4" width="1" height="1" fill="#4ADE80" />
            <rect x="6" y="3" width="1" height="1" fill="#4ADE80" />
            <rect x="9" y="3" width="1" height="1" fill="#4ADE80" />
            <rect x="10" y="4" width="1" height="1" fill="#4ADE80" />
          </g>
        </>
      );
  }
}

export function NavigationObject({
  kind,
  activation,
  reduceMotion,
  reduceEffects,
  visible,
  engraved = true,
}: Props) {
  const root = useRef<SVGSVGElement>(null);
  const consumed = useRef(0);
  const animations = useRef<Animation[]>([]);

  useEffect(() => {
    const cancel = () => {
      animations.current.forEach((animation) => animation.cancel());
      animations.current = [];
    };
    cancel();
    if (activation === consumed.current) return cancel;
    consumed.current = activation;
    if (activation && visible && !reduceMotion && root.current) {
      animations.current = animateObject(root.current, kind, !reduceEffects, engraved);
      animations.current.forEach((animation) => {
        void animation.finished
          .then(() => {
            animations.current = animations.current.filter((item) => item !== animation);
          })
          .catch(() => {
            animations.current = animations.current.filter((item) => item !== animation);
          });
      });
    }
    return cancel;
  }, [activation, kind, reduceEffects, reduceMotion, visible, engraved]);

  return (
    <svg
      ref={root}
      className={`navigation-object pixel-nav-object object-${kind}`}
      data-object={kind}
      viewBox="0 0 16 16"
      width="18"
      height="18"
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
    >
      <PixelNavGlyph kind={kind} />
    </svg>
  );
}
