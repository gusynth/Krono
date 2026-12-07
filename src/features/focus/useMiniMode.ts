import { useEffect, useState } from 'react';
import { miniStateSchema, type MiniAction, type MiniCorner } from '../../../shared/contracts/mini';

export function useMiniMode() {
  const [value, setValue] = useState({
      active: false,
      pinned: false,
      corner: null as MiniCorner | null | undefined,
      comfortable: false,
      canReposition: true,
    }),
    [error, setError] = useState<string | null>(null);
  const api = window.krono?.mini;
  useEffect(() => {
    if (!api) return;
    let alive = true;
    const accept = (input: unknown) => {
      if (alive)
        setValue({
          comfortable: false,
          canReposition: true,
          corner: null,
          ...miniStateSchema.parse(input),
        });
    };
    const off = api.subscribe((input) => {
      try {
        accept(input);
      } catch {
        setError('Resposta inválida da janela.');
      }
    });
    void api
      .command('read')
      .then(accept)
      .catch(() => {});
    return () => {
      alive = false;
      off();
    };
  }, [api]);
  async function command(action: MiniAction) {
    if (!api) return false;
    try {
      setValue({
        comfortable: false,
        canReposition: true,
        corner: null,
        ...miniStateSchema.parse(await api.command(action)),
      });
      setError(null);
      return true;
    } catch {
      setError(
        action === 'pin' || action === 'floating'
          ? 'O sistema não conseguiu alterar a fixação do mini timer.'
          : action === 'size' || action === 'enter'
            ? 'O sistema não conseguiu redimensionar a janela.'
            : 'Não foi possível alterar o modo da janela.',
      );
      return false;
    }
  }
  return { ...value, error, reportError: setError, available: !!api, command };
}
