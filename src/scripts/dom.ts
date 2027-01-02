type Child = Node | string | number | null | undefined | false;
/** Builds an element. Text always goes in as text, so nothing a client typed can become markup. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, any> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key in node && !key.includes('-') && key !== 'list') (node as any)[key] = value;
    else node.setAttribute(key, String(value));
  }
  node.append(...children.filter(c => c !== null && c !== undefined && c !== false).map(c => typeof c === 'number' ? String(c) : c as Node | string));
  return node;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export async function api(path: string, body?: unknown) {
  let response: Response;
  try {
    response = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch { throw new ApiError(0, 'No hay conexión. Revisa tu internet e inténtalo de nuevo.'); }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, data.error || 'Algo falló. Inténtalo de nuevo.');
  return data;
}
export const waLink = (phone: string, message: string) => `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
