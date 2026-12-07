import type { ReactNode } from 'react';
import { PixelIcon, type PixelIconName } from './PixelIcons';

/** Título de tela em caixa baixa com sigilo 8-bit sombrio ao lado. */
export function PageHeading({
  id,
  icon,
  children,
}: {
  id: string;
  icon: PixelIconName;
  children: ReactNode;
}) {
  return (
    <div className="clean-heading">
      <h1 id={id}>
        <span className="heading-sigil" aria-hidden="true">
          <PixelIcon name={icon} size={24} />
        </span>
        <span className="heading-text">{children}</span>
      </h1>
    </div>
  );
}
