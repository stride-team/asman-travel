import { add, intInRange, isRegion, isSlug, isTour, REGIONS } from './travel-model';

interface Submission {
  id?: unknown;
  error?: { code?: string; message?: string; fields?: Record<string, unknown> };
}
const phonePattern = /^\+?[\d().\s-]+$/;

export function mountTripPlanner(root: HTMLElement) {
  if (root.dataset.plannerReady) return;
  root.dataset.plannerReady = 'true';
  const qs = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const form = qs<HTMLFormElement>('[data-planner-form]');
  const stepSections = Array.from(form.querySelectorAll<HTMLElement>('[data-step]'));
  const progress = Array.from(form.querySelectorAll<HTMLElement>('[data-progress]'));
  const prev = qs<HTMLButtonElement>('[data-previous]');
  const next = qs<HTMLButtonElement>('[data-next]');
  const submit = qs<HTMLButtonElement>('[data-submit]');
  const message = qs('[data-planner-message]');
  const summary = qs('[data-planner-summary]');
  const done = qs('[data-planner-done]');
  const loading = qs('[data-planner-loading]');
  const unavailable = qs('[data-planner-unavailable]');
  const configRetry = qs<HTMLButtonElement>('[data-config-retry]');
  const tourNote = qs('[data-planner-tour]');
  const phone = form.elements.namedItem('phone') as HTMLInputElement;
  const name = form.elements.namedItem('name') as HTMLInputElement;
  const travelers = form.elements.namedItem('travelers') as HTMLInputElement;
  const budget = form.elements.namedItem('budget') as HTMLInputElement;
  const dates = form.elements.namedItem('dates') as HTMLInputElement;

  let index = 0;
  let pending = false;
  let checking = false;
  let tourTitle = '';
  let regionManuallyChanged = false;
  const prefill = new URLSearchParams(location.search);
  let tourSlug = prefill.get('tour');
  if (!isSlug(tourSlug)) tourSlug = null;
  const preferredRegion = prefill.get('region');
  let linkedRegion = isRegion(preferredRegion) ? preferredRegion : null;
  form.querySelectorAll<HTMLInputElement>('input[name=region]').forEach(radio => {
    if (isRegion(preferredRegion)) radio.checked = radio.value === preferredRegion;
  });
  travelers.value = intInRange(prefill.get('travelers') ?? '', 1, 30) ? prefill.get('travelers')! : travelers.value;
  dates.value = (prefill.get('dates') ?? '').slice(0, dates.maxLength);
  budget.value = (prefill.get('budget') ?? '').slice(0, budget.maxLength);
  const formData = () => new FormData(form);

  function setMessage(text: string) {
    message.textContent = text;
    message.hidden = !text;
  }
  function renderSummary() {
    summary.replaceChildren();
    const values = formData();
    const region = values.get('region');
    const details = [
      ['Направление', isRegion(region) ? REGIONS[region] : 'Помогите выбрать'],
      ['Тур', tourTitle],
      ['Туристов', String(values.get('travelers') ?? '')],
      ['Даты', String(values.get('dates') || 'Гибкие')],
      ['Бюджет', String(values.get('budget') || 'Обсудим')],
    ];
    details.forEach(([label, value]) => {
      if (!value) return;
      const row = add(summary, 'div');
      add(row, 'dt', label);
      add(row, 'dd', value);
    });
  }
  function showStep(step: number, focus = true) {
    index = Math.min(Math.max(step, 0), stepSections.length - 1);
    setMessage('');
    stepSections.forEach((section, i) => { section.hidden = i !== index; });
    progress.forEach((item, i) => {
      if (i === index) item.setAttribute('aria-current', 'step');
      else item.removeAttribute('aria-current');
      item.classList.toggle('at-step-passed', i < index);
    });
    const last = index === stepSections.length - 1;
    prev.hidden = index < 1;
    next.hidden = last;
    submit.hidden = !last;
    if (last) renderSummary();
    if (focus) stepSections[index].querySelector('h2')?.focus({ preventScroll: false });
  }
  function validate(step: number) {
    const fields = stepSections[step].querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input:not([name=website]),textarea');
    if (step === 2) {
      const number = phone.value.trim();
      const digits = number.replace(/\D/g, '').length;
      phone.setCustomValidity(number && (!phonePattern.test(number) || digits < 7 || digits > 15) ? 'Введите телефон: от 7 до 15 цифр, можно с кодом страны.' : '');
      name.setCustomValidity(name.value && name.value.trim().length < 2 ? 'Укажите имя, не менее двух символов.' : '');
    }
    for (const field of fields) if (!field.reportValidity()) return false;
    return true;
  }
  phone.addEventListener('input', () => phone.setCustomValidity(''));
  name.addEventListener('input', () => name.setCustomValidity(''));
  form.querySelectorAll<HTMLInputElement>('input[name=region]').forEach(input => input.addEventListener('change', () => {
    regionManuallyChanged = true;
    if (input.value !== linkedRegion && tourSlug) {
      // A different direction should not carry an unrelated selected tour.
      tourSlug = null;
      tourTitle = '';
      tourNote.hidden = true;
    }
  }));
  next.addEventListener('click', () => { if (validate(index)) showStep(index + 1); });
  prev.addEventListener('click', () => { if (!pending) showStep(index - 1); });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (pending) return;
    if (index < stepSections.length - 1) {
      if (validate(index)) showStep(index + 1);
      return;
    }
    if (!validate(index)) return;
    const values = formData();
    const payload = {
      name: String(values.get('name') ?? '').trim(),
      phone: String(values.get('phone') ?? '').trim(),
      region: String(values.get('region') ?? ''),
      dates: String(values.get('dates') ?? '').trim(),
      budget: String(values.get('budget') ?? '').trim(),
      travelers: Number(values.get('travelers')),
      consent: values.get('consent') === 'on',
      comment: String(values.get('comment') ?? '').trim(),
      website: String(values.get('website') ?? ''),
      ...(tourSlug ? { tourSlug } : {}),
    };
    pending = submit.disabled = prev.disabled = true;
    form.setAttribute('aria-busy', 'true');
    submit.textContent = 'Отправляем…';
    setMessage('');
    try {
      const response = await fetch('/api/v1/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
      });
      const result = await response.json().catch(() => null) as Submission | null;
      if (response.status === 201 && result && typeof result.id === 'number' && Number.isSafeInteger(result.id) && result.id > 0) {
        qs('[data-lead-reference]').textContent = 'Номер заявки: ' + String(result.id);
        // Release customer data from the page after a confirmed write.
        form.reset();
        summary.replaceChildren();
        form.hidden = true;
        done.hidden = false;
        done.querySelector('h2')?.focus();
        return;
      }
      if (response.status === 429) {
        setMessage('Слишком много попыток. Подождите перед повторной отправкой или напишите агентству.');
      } else if (response.status === 400 || response.status === 422) {
        const knownFields: Record<string, string> = { name: 'имя', phone: 'телефон', travelers: 'количество туристов', consent: 'согласие', tourSlug: 'выбранный тур', dates: 'даты', budget: 'бюджет', comment: 'пожелания', region: 'направление' };
        const invalid = Object.keys(result?.error?.fields ?? {}).flatMap(field => Object.hasOwn(knownFields, field) ? [knownFields[field]] : []);
        setMessage(invalid.length ? 'Проверьте поля: ' + invalid.join(', ') + '.' : 'Проверьте данные заявки и попробуйте ещё раз.');
      } else {
        setMessage('Не удалось подтвердить приём заявки. Свяжитесь с агентством, если проблема повторяется.');
      }
    } catch {
      setMessage('Не удалось подтвердить приём заявки. Проверьте связь или напишите агентству напрямую.');
    } finally {
      pending = submit.disabled = prev.disabled = false;
      form.removeAttribute('aria-busy');
      submit.textContent = 'Отправить заявку →';
    }
  });
  async function checkConfig() {
    if (checking) return;
    checking = true;
    loading.hidden = false;
    unavailable.hidden = true;
    try {
      const resp = await fetch('/api/v1/config', { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
      if (!resp.ok) throw new Error('Configuration is unavailable');
      const config = await resp.json() as { leadsEnabled?: unknown };
      if (!root.isConnected) return;
      if (config.leadsEnabled !== true) {
        unavailable.hidden = false;
        return;
      }
      form.hidden = false;
      showStep(0, false);
      if (tourSlug) {
        const selectedSlug = tourSlug;
        void fetch('/api/v1/tours/' + encodeURIComponent(selectedSlug), { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) })
          .then(response => !response.ok ? null : response.json() as Promise<{ tour?: unknown }>)
          .then(data => {
            if (!root.isConnected || tourSlug !== selectedSlug) return;
            if (!data || !isTour(data.tour)) {
              tourSlug = null;
              tourNote.textContent = 'Выбранный тур недоступен. Можно оставить запрос без привязки к предложению.';
              tourNote.hidden = false;
              return;
            }
            tourTitle = data.tour.title;
            linkedRegion = data.tour.region;
            if (!regionManuallyChanged && !isRegion(preferredRegion)) {
              form.querySelectorAll<HTMLInputElement>('input[name=region]').forEach(radio => {
                radio.checked = radio.value === linkedRegion;
              });
            }
            tourNote.textContent = 'По туру: ' + tourTitle;
            tourNote.hidden = false;
            if (index === 2) renderSummary();
          }).catch(() => { if (tourSlug === selectedSlug) tourSlug = null; });
      }
    } catch {
      if (root.isConnected) unavailable.hidden = false;
    } finally {
      checking = false;
      loading.hidden = true;
    }
  }
  configRetry.addEventListener('click', () => void checkConfig());
  void checkConfig();
}
