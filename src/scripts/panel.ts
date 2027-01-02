// The salon's private panel: the day's agenda, search, services and team.
import { addDays, durationLabel, list, longDay, panamaNow, priceLabel, salonHours, timeLabel, weekdayOf, type Range } from './booking';
import { api, ApiError, h, waLink } from './dom';

type Service = { id: number; category: string; name: string; note: string; minutes: number | null; price_cents: number | null; active: boolean; professionals: number[] };
type Person = { id: number; name: string; active: boolean; hours: Record<string, Range> | null };
type Appointment = { id: string; professional_id: number; kind: 'booking' | 'block'; status: 'booked' | 'done' | 'no_show' | 'cancelled'; source: 'web' | 'salon'; items: { id: number; name: string; price_cents: number | null }[]; client_name: string; client_phone: string; note: string; date: string; start: number; minutes: number };
type Data = { services: Service[]; professionals: Person[]; online: boolean };

const STATUS = { booked: 'Pendiente', done: 'Atendida', no_show: 'No vino', cancelled: 'Cancelada' };
const WEEK = [['1', 'Lunes'], ['2', 'Martes'], ['3', 'Miércoles'], ['4', 'Jueves'], ['5', 'Viernes'], ['6', 'Sábado'], ['0', 'Domingo']];
const clock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
const minutesOf = (value: string) => { const [hour, minute] = value.split(':').map(Number); return hour * 60 + minute; };
const capital = (text: string) => text[0].toUpperCase() + text.slice(1);
const what = (a: Appointment) => a.kind === 'block' ? a.note || 'Bloqueado' : list(a.items.map(i => i.name));
const span = (a: Appointment) => `${timeLabel(a.start)} a ${timeLabel(a.start + a.minutes)}`;

export async function startPanel(root: HTMLElement) {
  let data: Data;
  let day = panamaNow().iso;
  let view: 'agenda' | 'buscar' | 'servicios' | 'equipo' = 'agenda';
  let timer = 0, drawn = '';
  const nameOf = (id: number) => data.professionals.find(p => p.id === id)?.name ?? '';

  const body = h('div', { className: 'panel-body' });
  const notice = h('p', { className: 'panel-notice', role: 'status', hidden: true });
  const tell = (message: string, bad = false) => { notice.textContent = message; notice.hidden = !message; notice.classList.toggle('bad', bad); };
  const tabs = h('nav', { className: 'panel-tabs', 'aria-label': 'Secciones del panel' });
  const online = h('div', { className: 'panel-online' });

  /** Runs a request. An expired session goes back to the sign-in; other errors are shown. */
  async function attempt<T>(work: () => Promise<T>, show: (message: string) => void = m => tell(m, true)): Promise<T | undefined> {
    try { return await work(); } catch (error) {
      if ((error as ApiError).status === 401 && data) signIn(); else show((error as Error).message);
    }
  }

  function signIn(message = '') {
    clearInterval(timer); document.querySelector<HTMLDialogElement>('dialog.sheet')?.remove();
    const key = h('input', { type: 'password', id: 'clave', autocomplete: 'current-password', required: true });
    const problem = h('p', { className: 'panel-error', role: 'alert' }, message);
    const enter = h('button', { className: 'button' }, 'Entrar');
    root.replaceChildren(h('form', { className: 'panel-login', onsubmit: async (event: Event) => {
      event.preventDefault(); enter.disabled = true; problem.textContent = '';
      try { await api('/api/panel/entrar/', { clave: key.value }); await open(); }
      catch (error) { problem.textContent = (error as Error).message; key.select(); }
      enter.disabled = false;
    } }, h('img', { src: '/images/logo-gersys.webp', alt: 'Gersys Hair Studio', width: 900, height: 416 }), h('h1', {}, 'Panel del salón'), h('label', { htmlFor: 'clave' }, 'Clave'), key, problem, enter));
    key.focus();
  }

  async function open() {
    data = await api('/api/panel/datos/');
    root.replaceChildren(
      h('header', { className: 'panel-bar' }, h('a', { href: '/', className: 'panel-logo' }, h('img', { src: '/images/logo-gersys.webp', alt: 'Ir a la web', width: 900, height: 416 })), tabs,
        h('button', { type: 'button', className: 'quiet', onclick: async () => { await attempt(() => api('/api/panel/salir/', {})); signIn(); } }, 'Salir')),
      online, notice, body);
    drawOnline(); go(view);
    clearInterval(timer);
    timer = window.setInterval(() => { if (view === 'agenda' && !document.hidden && !document.querySelector('dialog[open]')) loadDay(true); }, 60_000);
  }

  function drawOnline() {
    online.classList.toggle('on', data.online);
    online.replaceChildren(h('p', {}, h('strong', {}, data.online ? 'Reservas en línea activas. ' : 'Reservas en línea apagadas. '),
      data.online ? 'La web muestra las horas libres de esta agenda.' : 'La web sigue pidiendo citas por WhatsApp. Antes de activarlas, pasa aquí las citas que ya tienes en AgendaPro.'),
    h('button', { type: 'button', className: 'button small outline', onclick: async () => {
      if (!data.online && !confirmOnline()) return;
      await attempt(async () => { await api('/api/panel/online/', { online: !data.online }); data.online = !data.online; drawOnline(); });
    } }, data.online ? 'Apagar' : 'Activar'));
  }
  // A second tap instead of a dialog: the first one explains, the second one turns it on.
  let armed = false;
  function confirmOnline() {
    if (armed) { armed = false; return true; }
    armed = true;
    online.querySelector('button')!.textContent = 'Sí, ya pasé las citas';
    setTimeout(() => { if (armed) { armed = false; drawOnline(); } }, 8000);
    return false;
  }

  function go(next: typeof view) {
    view = next; tell(''); drawn = '';
    tabs.replaceChildren(...([['agenda', 'Agenda'], ['buscar', 'Buscar'], ['servicios', 'Servicios'], ['equipo', 'Equipo']] as const).map(([id, label]) =>
      h('button', { type: 'button', 'aria-current': view === id ? 'page' : null, onclick: () => go(id) }, label)));
    ({ agenda: showDay, buscar: showSearch, servicios: showServices, equipo: showTeam })[view]();
  }
  async function reload() { await attempt(async () => { data = await api('/api/panel/datos/'); go(view); }); }

  // Agenda ------------------------------------------------------------------
  const board = h('div', { className: 'board-wrap' });
  function showDay() {
    const picker = h('input', { type: 'date', value: day, 'aria-label': 'Ir a una fecha', onchange: () => { if (picker.value) { day = picker.value; showDay(); } } });
    const move = (step: number) => () => { day = step ? addDays(day, step) : panamaNow().iso; showDay(); };
    const icon = (d: string) => { const s = document.createElement('span'); s.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`; return s.firstChild!; };
    body.replaceChildren(h('div', { className: 'day-bar' },
      h('h1', {}, capital(longDay(day))),
      h('div', { className: 'day-tools' },
        h('button', { type: 'button', className: 'square', 'aria-label': 'Día anterior', onclick: move(-1) }, icon('M15 5l-7 7 7 7')),
        h('button', { type: 'button', className: 'button small outline', onclick: move(0) }, 'Hoy'),
        h('button', { type: 'button', className: 'square', 'aria-label': 'Día siguiente', onclick: move(1) }, icon('M9 5l7 7-7 7')),
        picker,
        h('button', { type: 'button', className: 'button small outline', onclick: () => editBlock() }, 'Bloquear horas'),
        h('button', { type: 'button', className: 'button small', onclick: () => editBooking() }, 'Nueva cita'))), board);
    drawn = ''; board.replaceChildren(h('p', { className: 'panel-empty' }, 'Cargando…')); loadDay();
  }

  async function loadDay(quiet = false) {
    const wanted = day;
    const rows = await attempt<Appointment[]>(() => api(`/api/panel/dia/?fecha=${wanted}`), m => { if (!quiet) board.replaceChildren(h('p', { className: 'panel-empty' }, m)); });
    if (!rows || wanted !== day || view !== 'agenda') return;
    const signature = JSON.stringify(rows);
    if (signature === drawn) return;
    drawn = signature; drawBoard(rows);
  }

  const card = (a: Appointment, extra: Record<string, any> = {}) => h('button', { type: 'button', className: `event kind-${a.kind} ${a.status}`, onclick: () => showAppointment(a), ...extra },
    h('b', {}, a.kind === 'block' ? what(a) : a.client_name), h('span', {}, a.kind === 'block' ? span(a) : `${timeLabel(a.start)} · ${what(a)}`),
    a.kind === 'booking' && (a.source === 'web' || a.status !== 'booked') ? h('small', {}, a.status !== 'booked' ? STATUS[a.status] : 'Desde la web') : null);

  function drawBoard(rows: Appointment[]) {
    const people = data.professionals.filter(p => p.active || rows.some(r => r.professional_id === p.id));
    // Blocks that cross midnight are cut to the day on screen.
    const today = rows.map(r => r.date === day ? r : { ...r, top: 0, tall: r.start + r.minutes - 1440 }).map(r => ({ r, top: 'top' in r ? 0 : r.start, tall: 'tall' in r ? r.tall as number : r.minutes }));
    const bounds = people.map(p => p.hours ? p.hours[weekdayOf(day)] : salonHours[weekdayOf(day)]).filter(Boolean) as Range[];
    const first = Math.floor(Math.min(...bounds.map(b => b[0]), ...today.filter(t => t.r.kind === 'booking').map(t => t.top), 600) / 60) * 60;
    const lastMinute = Math.ceil(Math.max(...bounds.map(b => b[1]), ...today.filter(t => t.r.kind === 'booking').map(t => t.top + t.tall), 960) / 60) * 60;
    const scale = 1.25, y = (minute: number) => (Math.min(Math.max(minute, first), lastMinute) - first) * scale;
    const grid = h('div', { className: 'board', style: `--people:${people.length};--tall:${(lastMinute - first) * scale}px;--hour:${60 * scale}px` },
      h('div', { className: 'board-head' }), ...people.map(p => h('div', { className: 'board-head' }, p.name)),
      h('div', { className: 'board-hours' }, ...Array.from({ length: (lastMinute - first) / 60 }, (_, i) => h('span', { style: `top:${i * 60 * scale}px` }, timeLabel(first + i * 60).replace(':00', '')))),
      ...people.map(p => {
        const hours = p.hours ? p.hours[weekdayOf(day)] : salonHours[weekdayOf(day)];
        const off = hours ? [[first, hours[0]], [hours[1], lastMinute]] : [[first, lastMinute]];
        const column = h('div', { className: 'board-column', onclick: (event: MouseEvent) => {
          if (event.target !== column) return;
          editBooking({ person: p.id, start: first + Math.floor((event.offsetY / scale) / 30) * 30 });
        } }, ...off.filter(([a, b]) => b > a).map(([a, b]) => h('div', { className: 'off', style: `top:${y(a)}px;height:${y(b) - y(a)}px` })),
          ...today.filter(t => t.r.professional_id === p.id && t.top < lastMinute && t.top + t.tall > first).map(t => card(t.r, { style: `top:${y(t.top)}px;height:${Math.max(y(t.top + t.tall) - y(t.top) - 2, 22)}px` })));
        const now = panamaNow();
        if (day === now.iso && now.minute > first && now.minute < lastMinute) column.append(h('div', { className: 'now', style: `top:${y(now.minute)}px` }));
        return column;
      }));
    const agenda = h('ol', { className: 'day-list' }, ...today.map(({ r }) => h('li', {}, card(r), h('span', { className: 'who' }, nameOf(r.professional_id)))));
    board.replaceChildren(grid, today.length ? agenda : h('p', { className: 'panel-empty day-list' }, 'No hay citas este día.'));
  }

  // Dialogs -----------------------------------------------------------------
  function sheet(title: string, ...content: (Node | null)[]) {
    document.querySelector('dialog.sheet')?.remove();
    const dialog = h('dialog', { className: 'sheet', 'aria-label': title }, h('div', { className: 'sheet-head' }, h('h2', {}, title), h('button', { type: 'button', className: 'quiet', onclick: () => dialog.close() }, 'Cerrar')), ...content.filter(Boolean) as Node[]);
    dialog.addEventListener('close', () => dialog.remove());
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
    document.body.append(dialog); dialog.showModal();
    return dialog;
  }
  /** A form in a dialog that saves, closes and refreshes, or keeps what was typed and says what failed. */
  function editor(title: string, fields: (Node | null)[], save: () => Promise<unknown>, done: () => void, action = 'Guardar') {
    const problem = h('p', { className: 'panel-error', role: 'alert' }), button = h('button', { className: 'button' }, action);
    const dialog = sheet(title, h('form', { className: 'sheet-form', onsubmit: async (event: Event) => {
      event.preventDefault(); button.disabled = true; problem.textContent = '';
      await attempt(async () => { await save(); dialog.close(); done(); }, m => { problem.textContent = m; });
      button.disabled = false;
    } }, ...fields.filter(Boolean) as Node[], problem, button));
  }
  const field = (label: string, control: HTMLElement, help?: string) => h('label', { className: 'sheet-field' }, h('span', {}, label), control, help ? h('small', {}, help) : null);
  const personSelect = (selected: number, everyone = false) => h('select', {}, ...everyone ? [new Option('Todo el equipo', '0', false, !selected)] : [],
    ...data.professionals.filter(p => p.active || p.id === selected).map(p => new Option(p.name, String(p.id), false, p.id === selected)));
  const row = (...fields: Node[]) => h('div', { className: 'sheet-row' }, ...fields);

  function editBooking({ person = data.professionals.find(p => p.active)?.id ?? 0, start = 540 } = {}) {
    const who = personSelect(person), date = h('input', { type: 'date', value: day, required: true }), time = h('input', { type: 'time', value: clock(start), step: 300, required: true });
    const length = h('input', { type: 'number', min: 5, max: 720, step: 5, value: '60', required: true });
    const name = h('input', { type: 'text', maxLength: 60, required: true, autocomplete: 'off' }), tel = h('input', { type: 'tel', maxLength: 24, autocomplete: 'off' }), note = h('textarea', { rows: 2, maxLength: 300 });
    const boxes = data.services.filter(s => s.active).map(s => h('input', { type: 'checkbox', value: String(s.id), onchange: () => {
      const sum = boxes.filter(b => b.checked).reduce((n, b) => n + (data.services.find(x => x.id === Number(b.value))!.minutes ?? 0), 0);
      if (sum) length.value = String(sum);
    } }));
    editor('Nueva cita', [
      field('Clienta', name), field('WhatsApp (opcional)', tel),
      h('fieldset', { className: 'sheet-checks' }, h('legend', {}, 'Servicios'), ...boxes.map(b => h('label', {}, b, data.services.find(s => s.id === Number(b.value))!.name))),
      field('Profesional', who), row(field('Día', date), field('Hora', time), field('Minutos', length)), field('Nota (opcional)', note),
    ], () => api('/api/panel/cita/', { servicios: boxes.filter(b => b.checked).map(b => Number(b.value)), profesional: Number(who.value), fecha: date.value, hora: minutesOf(time.value), minutos: Number(length.value), nombre: name.value, telefono: tel.value, nota: note.value }),
    () => { day = date.value; showDay(); }, 'Guardar cita');
  }

  function editBlock() {
    const who = personSelect(0, true), date = h('input', { type: 'date', value: day, required: true });
    const [open, close] = salonHours[weekdayOf(day)];
    const from = h('input', { type: 'time', value: clock(open), required: true }), to = h('input', { type: 'time', value: clock(close), required: true });
    const note = h('input', { type: 'text', maxLength: 300, placeholder: 'Feriado, almuerzo, permiso…' });
    editor('Bloquear horas', [h('p', {}, 'Nadie podrá reservar en la web durante estas horas.'), field('Para', who), field('Día', date), row(field('Desde', from), field('Hasta', to)), field('Motivo (opcional)', note)],
      async () => {
        const start = minutesOf(from.value), minutes = minutesOf(to.value) - start;
        if (minutes <= 0) throw new Error('La hora final debe ser después de la inicial.');
        await api('/api/panel/cita/', { tipo: 'bloqueo', profesional: Number(who.value), fecha: date.value, hora: start, minutos: minutes, nota: note.value }).catch(error => {
          if (error.status === 409) error.message = 'Ya hay una cita en esas horas. Muévela o cancélala antes de bloquear.';
          throw error;
        });
      }, () => { day = date.value; showDay(); }, 'Bloquear');
  }

  function showAppointment(a: Appointment) {
    const refresh = () => view === 'buscar' ? search() : showDay();
    const block = a.kind === 'block';
    const price = a.items.length && a.items.every(i => i.price_cents !== null) ? priceLabel(a.items.reduce((n, i) => n + i.price_cents!, 0)) : 'Por evaluar';
    const status = (next: Appointment['status'], label: string, quiet = false) => h('button', { type: 'button', className: quiet ? 'quiet' : 'button small outline', onclick: async () => {
      await attempt(async () => { await api('/api/panel/estado/', { id: a.id, estado: next }); dialog.close(); refresh(); }, m => { problem.textContent = m; });
    } }, label);
    const problem = h('p', { className: 'panel-error', role: 'alert' });
    const cancel = h('button', { type: 'button', className: 'quiet danger', onclick: () => cancel.replaceWith(h('span', { className: 'sure' }, block ? '¿Quitar el bloqueo?' : '¿Cancelar la cita?', status('cancelled', 'Sí', true))) }, block ? 'Quitar bloqueo' : 'Cancelar cita');
    const reminder = `Hola ${a.client_name}, te recordamos tu cita en Gersys Hair Studio: ${what(a)}, ${longDay(a.date)}, ${timeLabel(a.start)}, con ${nameOf(a.professional_id)}. ¿Nos confirmas que vienes?`;
    const dialog = sheet(block ? what(a) : a.client_name,
      h('dl', { className: 'facts' }, ...([!block && ['Servicio', what(a)], ['Cuándo', `${capital(longDay(a.date))}, ${span(a)}`], ['Con', nameOf(a.professional_id)], !block && ['Precio', price],
        a.client_phone && ['WhatsApp', `+${a.client_phone}`], !block && a.note && ['Nota', a.note], !block && ['Estado', STATUS[a.status] + (a.source === 'web' ? ', reservada en la web' : '')]].filter(Boolean) as string[][])
        .map(([t, d]) => h('div', {}, h('dt', {}, t), h('dd', {}, d)))),
      a.client_phone && a.status === 'booked' ? h('a', { className: 'button whatsapp', href: waLink(a.client_phone, reminder), target: '_blank', rel: 'noopener noreferrer' }, 'Enviar recordatorio por WhatsApp') : null,
      problem,
      h('div', { className: 'sheet-actions' },
        ...(a.status === 'cancelled' ? [status('booked', 'Recuperar cita')] : [
          h('button', { type: 'button', className: 'button small outline', onclick: () => editMove(a, refresh) }, block ? 'Cambiar horas' : 'Mover o editar'),
          ...(block ? [] : a.status === 'booked' ? [status('done', 'Atendida'), status('no_show', 'No vino')] : [status('booked', 'Volver a pendiente')]),
          cancel])));
  }

  function editMove(a: Appointment, refresh: () => void) {
    const who = personSelect(a.professional_id), date = h('input', { type: 'date', value: a.date, required: true }), time = h('input', { type: 'time', value: clock(a.start), required: true });
    const length = h('input', { type: 'number', min: 5, max: 1440, step: 5, value: String(a.minutes), required: true }), note = h('textarea', { rows: 2, maxLength: 300, value: a.note });
    editor(a.kind === 'block' ? 'Cambiar horas' : `Editar la cita de ${a.client_name}`, [field('Profesional', who), row(field('Día', date), field('Hora', time), field('Minutos', length)), field('Nota', note)],
      () => api('/api/panel/mover/', { id: a.id, profesional: Number(who.value), fecha: date.value, hora: minutesOf(time.value), minutos: Number(length.value), nota: note.value }),
      () => { if (view === 'agenda') day = date.value; refresh(); });
  }

  // Search ------------------------------------------------------------------
  const query = h('input', { type: 'search', placeholder: 'Nombre o teléfono', 'aria-label': 'Nombre o teléfono', minLength: 2 }), results = h('div', {});
  async function search() {
    if (query.value.trim().length < 2) return;
    const rows = await attempt<Appointment[]>(() => api(`/api/panel/buscar/?q=${encodeURIComponent(query.value)}`));
    if (rows) results.replaceChildren(rows.length ? h('ol', { className: 'found' }, ...rows.map(a => h('li', {}, h('button', { type: 'button', onclick: () => showAppointment(a) },
      h('b', {}, a.client_name), h('span', {}, `${capital(longDay(a.date))} de ${a.date.slice(0, 4)}, ${timeLabel(a.start)}`), h('span', {}, `${what(a)}, con ${nameOf(a.professional_id)}`), h('small', {}, STATUS[a.status]))))) : h('p', { className: 'panel-empty' }, 'No encontramos citas con esos datos.'));
  }
  function showSearch() {
    body.replaceChildren(h('h1', {}, 'Buscar citas'), h('form', { className: 'search', onsubmit: (e: Event) => { e.preventDefault(); search(); } }, query, h('button', { className: 'button' }, 'Buscar')), results);
    query.focus();
  }

  // Services ----------------------------------------------------------------
  function showServices() {
    body.replaceChildren(h('div', { className: 'day-bar' }, h('h1', {}, 'Servicios'), h('button', { type: 'button', className: 'button small', onclick: () => editService() }, 'Agregar servicio')),
      h('p', { className: 'panel-help' }, 'Un servicio sin duración no se puede reservar en línea: la web invita a consultarlo por WhatsApp.'),
      ...[...new Set(data.services.map(s => s.category))].map(category => h('section', { className: 'rows' }, h('h2', {}, category),
        ...data.services.filter(s => s.category === category).map(s => h('button', { type: 'button', className: s.active ? 'row' : 'row inactive', onclick: () => editService(s) },
          h('b', {}, s.name), h('span', {}, s.minutes ? durationLabel(s.minutes) : 'Por WhatsApp'), h('span', {}, s.price_cents === null ? 'Por evaluar' : priceLabel(s.price_cents)),
          h('small', {}, s.active ? s.professionals.map(nameOf).join(', ') || (s.minutes ? 'Falta asignar quién lo hace' : '') : 'Oculto en la web'))))));
  }
  function editService(s?: Service) {
    const name = h('input', { type: 'text', value: s?.name ?? '', maxLength: 80, required: true }), category = h('input', { type: 'text', value: s?.category ?? '', maxLength: 40, required: true, list: 'categories' });
    const length = h('input', { type: 'number', min: 5, max: 720, step: 5, value: s?.minutes ? String(s.minutes) : '' }), price = h('input', { type: 'number', min: 0, step: '0.01', value: s?.price_cents != null ? String(s.price_cents / 100) : '' });
    const note = h('input', { type: 'text', value: s?.note ?? '', maxLength: 120 }), active = h('input', { type: 'checkbox', checked: s?.active ?? true });
    const boxes = data.professionals.filter(p => p.active || s?.professionals.includes(p.id)).map(p => ({ p, box: h('input', { type: 'checkbox', checked: s?.professionals.includes(p.id) ?? false }) }));
    editor(s ? 'Editar servicio' : 'Agregar servicio', [
      field('Nombre', name), field('Categoría', category), h('datalist', { id: 'categories' }, ...[...new Set(data.services.map(x => x.category))].map(c => new Option(c, c))),
      row(field('Minutos', length, 'Vacío: se consulta por WhatsApp'), field('Precio en $', price, 'Vacío: por evaluar')), field('Aclaración para la clienta (opcional)', note),
      h('fieldset', { className: 'sheet-checks' }, h('legend', {}, 'Quién lo hace'), ...boxes.map(({ p, box }) => h('label', {}, box, p.name))),
      h('label', { className: 'sheet-check' }, active, 'Mostrar en la web'),
    ], () => api('/api/panel/servicio/', { id: s?.id, name: name.value, category: category.value, minutes: length.value ? Number(length.value) : null, price_cents: price.value ? Math.round(Number(price.value) * 100) : null, note: note.value, active: active.checked, professionals: boxes.filter(b => b.box.checked).map(b => b.p.id) }), reload);
  }

  // Team --------------------------------------------------------------------
  function showTeam() {
    body.replaceChildren(h('div', { className: 'day-bar' }, h('h1', {}, 'Equipo'), h('button', { type: 'button', className: 'button small', onclick: () => editPerson() }, 'Agregar persona')),
      h('p', { className: 'panel-help' }, 'Cada persona sigue el horario del salón, salvo que le pongas uno propio.'),
      h('section', { className: 'rows' }, ...data.professionals.map(p => h('button', { type: 'button', className: p.active ? 'row' : 'row inactive', onclick: () => editPerson(p) }, h('b', {}, p.name),
        h('span', {}, !p.active ? 'Ya no atiende' : p.hours ? 'Horario propio' : 'Horario del salón'), h('small', {}, p.hours ? WEEK.filter(([d]) => p.hours![d]).map(([d, label]) => `${label} ${timeLabel(p.hours![d][0])} a ${timeLabel(p.hours![d][1])}`).join(' · ') : '')))));
  }
  function editPerson(p?: Person) {
    const name = h('input', { type: 'text', value: p?.name ?? '', maxLength: 60, required: true }), active = h('input', { type: 'checkbox', checked: p?.active ?? true });
    const own = h('input', { type: 'checkbox', checked: !!p?.hours, onchange: () => { table.hidden = !own.checked; } });
    const rows = WEEK.map(([d, label]) => {
      const [from, to] = p?.hours?.[d] ?? salonHours[Number(d)];
      return { d, label, on: h('input', { type: 'checkbox', checked: p?.hours ? !!p.hours[d] : true }), from: h('input', { type: 'time', value: clock(from), 'aria-label': `${label}, desde` }), to: h('input', { type: 'time', value: clock(to), 'aria-label': `${label}, hasta` }) };
    });
    const table = h('div', { className: 'week', hidden: !p?.hours }, ...rows.map(r => h('div', {}, h('label', {}, r.on, r.label), r.from, r.to)));
    editor(p ? 'Editar persona' : 'Agregar persona', [field('Nombre', name), h('label', { className: 'sheet-check' }, active, 'Atiende citas'), h('label', { className: 'sheet-check' }, own, 'Tiene un horario propio'), table,
      p ? null : h('p', { className: 'panel-help' }, 'Después, márcala en los servicios que hace.')],
      () => api('/api/panel/profesional/', { id: p?.id, name: name.value, active: active.checked, hours: own.checked ? Object.fromEntries(rows.filter(r => r.on.checked).map(r => [r.d, [minutesOf(r.from.value), minutesOf(r.to.value)]])) : null }), reload);
  }

  try { await open(); } catch (error) { signIn((error as ApiError).status === 401 ? '' : (error as Error).message); }
}
