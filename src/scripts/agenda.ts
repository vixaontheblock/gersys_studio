// The live booking form: real prices, professionals and free hours. Booking.astro shows it once the
// salon turns online booking on; until then visitors keep the WhatsApp form.
import { addDays, calendarDays, durationLabel, list, longDay, monthName, panamaNow, priceLabel, timeLabel } from './booking';
import { api, ApiError, h, waLink } from './dom';

type Service = { id: number; category: string; name: string; note: string; minutes: number | null; price_cents: number | null; professionals: number[] };
type Person = { id: number; name: string };

const total = (services: Service[]) => {
  const known = services.filter(s => s.price_cents !== null);
  if (!known.length) return 'Precio con evaluación previa';
  const sum = priceLabel(known.reduce((n, s) => n + s.price_cents!, 0));
  return known.length === services.length ? sum : `${sum} + lo que requiera evaluación`;
};

export async function startAgenda(root: HTMLElement, phone: string, selected: string) {
  const { services, professionals } = await api('/api/agenda/catalogo/') as { services: Service[]; professionals: Person[] };
  const bookable = services.filter(s => s.minutes && s.professionals.length);
  const consult = services.filter(s => !bookable.includes(s));
  if (!bookable.length) throw new ApiError(503, 'Sin servicios para reservar.');

  const today = panamaNow().iso;
  const state = { ids: new Set<number>(), person: 0, from: today, day: '', hour: -1 };
  let free: Record<string, number[]> = {}, last = today, request = 0;
  const chosen = () => bookable.filter(s => state.ids.has(s.id));
  const ask = (name: string) => waLink(phone, `Hola Gersys, vi sus servicios en su página web y me interesa: ${name}. ¿Me ayudan con disponibilidad y precio?`);

  // 1. Services
  const hint = h('p', { className: 'agenda-hint', hidden: true });
  const servicesError = h('p', { className: 'field-error', id: 'agenda-services-error', hidden: true }, 'Elige al menos un servicio.');
  const servicesField = h('fieldset', { 'aria-describedby': servicesError.id }, h('legend', {}, '¿Qué te quieres hacer? ', h('small', {}, 'Puedes elegir varios')), hint,
    ...[...new Set(bookable.map(s => s.category))].map(category => h('div', { className: 'menu-group' }, h('h3', {}, category),
      ...bookable.filter(s => s.category === category).map(s => h('label', { className: 'menu-item' },
        h('input', { type: 'checkbox', value: String(s.id), onchange: (e: Event) => {
          (e.target as HTMLInputElement).checked ? state.ids.add(s.id) : state.ids.delete(s.id);
          hint.hidden = servicesError.hidden = true; refresh();
        } }),
        h('span', { className: 'menu-name' }, s.name, s.note && h('small', {}, s.note)),
        h('span', { className: 'menu-facts' }, h('b', {}, s.price_cents === null ? 'Por evaluar' : priceLabel(s.price_cents)), h('small', {}, durationLabel(s.minutes!))))))),
    servicesError,
    consult.length > 0 && h('div', { className: 'menu-group' }, h('h3', {}, 'Con consulta previa'), h('p', { className: 'menu-help' }, 'El tiempo y el precio dependen de tu caso. Escríbenos y te orientamos.'),
      h('div', { className: 'chips' }, ...consult.map(s => h('a', { className: 'consult', href: ask(s.name), target: '_blank', rel: 'noopener noreferrer' }, s.name)))));

  // 2. Who, when
  const people = h('div', { className: 'chips' });
  const peopleField = h('fieldset', {}, h('legend', {}, '¿Con quién?'), people);
  const month = h('small', { className: 'calendar-month' }), days = h('div', { className: 'calendar-days' });
  const previous = h('button', { type: 'button', className: 'step', onclick: () => turn(-35) }, 'Fechas anteriores');
  const next = h('button', { type: 'button', className: 'step', onclick: () => turn(35) }, 'Más fechas');
  const calendarNote = h('p', { className: 'agenda-note', role: 'status' });
  const dayField = h('fieldset', {}, h('legend', {}, '¿Qué día? ', month),
    h('div', { className: 'calendar' }, h('div', { className: 'calendar-head', 'aria-hidden': 'true' }, ...'LMMJVSD'.split('').map(d => h('span', {}, d))), days), calendarNote,
    h('div', { className: 'calendar-steps' }, previous, next));
  const hours = h('div', { className: 'hours' });
  const hourError = h('p', { className: 'field-error', hidden: true }, 'Elige el día y la hora de tu cita.');
  const hourField = h('fieldset', {}, h('legend', {}, '¿A qué hora?'), hours, hourError);

  // 3. Contact
  const field = (id: string, label: string, control: HTMLElement, error?: string) => {
    const message = error ? h('p', { className: 'field-error', id: `${id}-error`, hidden: true }, error) : null;
    control.id = id; if (message) control.setAttribute('aria-describedby', message.id);
    control.addEventListener('input', () => { if (message) message.hidden = true; control.removeAttribute('aria-invalid'); });
    return { box: h('div', { className: 'field' }, h('label', { htmlFor: id }, label), control, message), fail: (bad: boolean) => { message!.hidden = !bad; control.setAttribute('aria-invalid', String(bad)); return bad && control; } };
  };
  const name = h('input', { type: 'text', autocomplete: 'name', maxLength: 60 }), tel = h('input', { type: 'tel', autocomplete: 'tel', maxLength: 24, inputMode: 'tel' });
  const note = h('textarea', { rows: 3, maxLength: 300, placeholder: 'Por ejemplo, si llevas tinte o decoloración' });
  const nameField = field('agenda-name', 'Tu nombre', name, 'Escribe tu nombre.');
  const telField = field('agenda-phone', 'Tu WhatsApp', tel, 'Escribe un número de teléfono válido.');
  const noteField = field('agenda-note', '¿Algo que debamos saber? (opcional)', note);

  // Summary
  const summary = h('dl', { className: 'summary' });
  const problem = h('p', { className: 'field-error', role: 'alert', hidden: true });
  const submit = h('button', { type: 'submit', className: 'button confirm' }, 'Confirmar reserva');
  const form = h('form', { className: 'booking-form', noValidate: true },
    h('div', { className: 'booking-fields' }, servicesField, peopleField, dayField, hourField, nameField.box, telField.box, noteField.box),
    h('div', { className: 'booking-send' }, h('p', { className: 'preview-label' }, 'Tu cita'), summary, problem, submit,
      h('p', { className: 'booking-note' }, 'La hora queda apartada a tu nombre. Puedes cancelarla desde el enlace que verás al confirmar.')));

  function turn(step: number) {
    state.from = step > 0 ? calendarDays(addDays(state.from, step))[0] : addDays(state.from, step);
    if (state.from < today) state.from = today;
    load();
  }
  const radio = (group: string, label: string, checked: boolean, pick: () => void, props: Record<string, any> = {}) =>
    h('label', { className: 'chip' }, h('input', { type: 'radio', name: group, checked, onchange: pick, ...props }), h('span', {}, label));

  function refresh() {
    const able = professionals.filter(p => chosen().every(s => s.professionals.includes(p.id)));
    if (!able.some(p => p.id === state.person)) state.person = 0;
    const ready = chosen().length > 0;
    peopleField.hidden = dayField.hidden = hourField.hidden = !ready;
    people.replaceChildren(...able.length
      ? [radio('persona', 'Quien esté libre', !state.person, () => { state.person = 0; load(); }), ...able.map(p => radio('persona', p.name, state.person === p.id, () => { state.person = p.id; load(); }))]
      : [h('p', { className: 'agenda-note' }, 'Nadie del equipo hace todos estos servicios. Reserva cada uno por separado o ', h('a', { href: ask(list(chosen().map(s => s.name))), target: '_blank', rel: 'noopener noreferrer' }, 'escríbenos por WhatsApp'), '.')]);
    dayField.hidden ||= !able.length; hourField.hidden ||= !able.length;
    if (ready && able.length) load(); else { request++; free = {}; draw(); }
  }

  async function load() {
    const mine = ++request;
    dayField.setAttribute('aria-busy', 'true'); calendarNote.textContent = 'Buscando horas libres…';
    try {
      const result = await api(`/api/agenda/horas/?servicios=${[...state.ids].join()}&profesional=${state.person}&desde=${state.from}`);
      if (mine !== request) return;
      free = result.days; last = result.last;
      calendarNote.textContent = Object.keys(free).length ? '' : 'No quedan horas libres en estas fechas.';
      draw();
    } catch (error) {
      if (mine !== request) return;
      free = {}; draw();
      calendarNote.replaceChildren((error as Error).message + ' ', h('button', { type: 'button', className: 'step', onclick: load }, 'Intentar de nuevo'));
    } finally { if (mine === request) dayField.removeAttribute('aria-busy'); }
  }

  function draw() {
    if (!free[state.day]) state.day = '';
    if (!free[state.day]?.includes(state.hour)) state.hour = -1;
    const shown = calendarDays(state.from);
    month.textContent = [...new Set(shown.filter(d => d >= today && d <= last).map(monthName))].join(' y ');
    const focusedDay = (document.activeElement as HTMLInputElement)?.name === 'agenda-dia';
    days.replaceChildren(...shown.map(iso => h('label', { className: 'day' },
      h('input', { type: 'radio', name: 'agenda-dia', value: iso, checked: iso === state.day, disabled: !free[iso], 'aria-label': longDay(iso) + (free[iso] ? '' : ', sin horas libres'),
        onchange: () => { state.day = iso; drawHours(); } }), h('span', {}, String(Number(iso.slice(8)))))));
    if (focusedDay) days.querySelector<HTMLInputElement>('input:checked')?.focus();
    previous.hidden = state.from <= today; next.hidden = addDays(shown[34], 1) > last;
    drawHours();
  }

  function drawHours() {
    const slots = free[state.day] ?? [];
    if (!slots.includes(state.hour)) state.hour = -1;
    hours.replaceChildren(...slots.length ? [['Mañana', 0, 720], ['Tarde', 720, 1080], ['Noche', 1080, 1440]].flatMap(([label, from, to]) => {
      const part = slots.filter(s => s >= (from as number) && s < (to as number));
      return part.length ? [h('p', { className: 'hours-label' }, label as string), h('div', { className: 'chips' }, ...part.map(s =>
        radio('agenda-hora', timeLabel(s), s === state.hour, () => { state.hour = s; hourError.hidden = true; drawSummary(); })))] : [];
    }) : [h('p', { className: 'agenda-note' }, 'Elige primero el día.')]);
    drawSummary();
  }

  function drawSummary() {
    const picks = chosen();
    problem.hidden = true;
    summary.replaceChildren(...([
      ['Servicio', picks.length ? list(picks.map(s => s.name)) : 'Sin elegir'],
      ['Con', professionals.find(p => p.id === state.person)?.name ?? 'Quien esté libre'],
      ['Cuándo', state.day ? longDay(state.day) + (state.hour >= 0 ? `, ${timeLabel(state.hour)}` : '') : 'Sin elegir'],
      ...picks.length ? [['Duración', durationLabel(picks.reduce((n, s) => n + s.minutes!, 0))], ['Total', total(picks)]] : [],
    ]).map(([term, value]) => h('div', {}, h('dt', {}, term), h('dd', {}, value))));
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const digits = tel.value.replace(/\D/g, '').length;
    servicesError.hidden = chosen().length > 0;
    hourError.hidden = state.hour >= 0;
    const bad = [
      !servicesError.hidden && servicesField.querySelector('input'),
      !servicesError.hidden ? false : !hourError.hidden && (hourField.querySelector('input') ?? days.querySelector<HTMLInputElement>('input:not(:disabled)') ?? next),
      nameField.fail(!name.value.trim()), telField.fail(digits < 7 || digits > 15),
    ].find(Boolean) as HTMLElement | undefined;
    if (bad) return bad.focus();
    submit.disabled = true; submit.textContent = 'Reservando…'; problem.hidden = true;
    try {
      const booked = await api('/api/agenda/reservar/', { servicios: [...state.ids], profesional: state.person, fecha: state.day, hora: state.hour, nombre: name.value, telefono: tel.value, nota: note.value });
      (window as any).gtag?.('event', 'generate_lead', { method: 'agenda', services: chosen().map(s => s.name).join(', ') });
      confirmed(booked);
    } catch (error) {
      if ((error as ApiError).status === 409) { await load(); }
      problem.textContent = (error as Error).message; problem.hidden = false;
    } finally { submit.disabled = false; submit.textContent = 'Confirmar reserva'; }
  });

  function confirmed(booked: any) {
    const names = list(booked.items.map((i: any) => i.name));
    const message = [
      `Hola Gersys, vi sus servicios en su página web y reservé: ${names}.`, '',
      `Día: ${longDay(booked.date)}`, `Hora: ${timeLabel(booked.start)}`, `Con: ${booked.professional}`, `Nombre: ${booked.client_name}`,
      ...(note.value.trim() ? [`Nota: ${note.value.trim()}`] : []),
      '', `Ver o cancelar: ${location.origin}/cita/?id=${booked.id}`,
    ].join('\n');
    const title = h('h3', { tabIndex: -1 }, 'Tu cita está reservada');
    form.replaceWith(h('div', { className: 'confirmed' }, title,
      h('p', { className: 'confirmed-when' }, `${longDay(booked.date)}, ${timeLabel(booked.start)}`),
      h('p', {}, `${names} con ${booked.professional}. Plaza Villas del Golf, local #4.`),
      h('a', { className: 'button whatsapp', href: waLink(phone, message), target: '_blank', rel: 'noopener noreferrer' }, 'Avisar al salón por WhatsApp'),
      h('p', { className: 'booking-note' }, '¿Necesitas revisarla o cancelarla? ', h('a', { href: `/cita/?id=${booked.id}` }, 'Ver mi cita'), '. El mensaje de WhatsApp también lleva este enlace.')));
    title.focus({ preventScroll: true }); document.querySelector('#reservar')!.scrollIntoView();
  }

  /** Called from "Reservar" buttons elsewhere on the page. */
  function pick(wanted: string) {
    const exact = bookable.find(s => s.name === wanted);
    const box = exact && servicesField.querySelector<HTMLInputElement>(`input[value="${exact.id}"]`);
    if (box) { if (!box.checked) box.click(); return; }
    const other = consult.find(s => s.name === wanted);
    if (other) { hint.replaceChildren(`${other.name} necesita una consulta previa. `, h('a', { href: ask(other.name), target: '_blank', rel: 'noopener noreferrer' }, 'Escríbenos por WhatsApp'), ' y te damos precio y hora.'); hint.hidden = false; }
  }
  refresh();
  if (selected) pick(selected);
  root.replaceChildren(form);
  return pick;
}
