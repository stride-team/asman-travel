import { add, currencyLabel, describeNights, intInRange, isCurrency, isRegion, isSlug, isTour, numberLabel } from './travel-model';
import { localeFromPath } from '../i18n/routes';
import { funnelCopy, funnelMessage, STYLE_KEYS, type TravelStyle } from '../i18n/funnel/copy';

interface Submission {
  id?: unknown;
  error?: { code?: string; message?: string; fields?: Record<string, unknown> };
}
const phonePattern = /^\+?[\d().\s-]+$/;
const draftKey = 'asman-planner-choices-v2';
const safeDraftKeys = ['region', 'nights', 'adults', 'children', 'currency', 'travelStyle'] as const;
type DraftKey = typeof safeDraftKeys[number];
const isStyle = (value: unknown): value is TravelStyle => STYLE_KEYS.some(style=>style===value);

function validDraftChoice(key: DraftKey, value: unknown): value is string {
  if(typeof value !== 'string') return false;
  if (key==='region') return !value || isRegion(value);
  if (key==='nights') return !value || intInRange(value,1,365);
  if (key==='adults') return intInRange(value,1,30);
  if (key==='children') return intInRange(value,0,29);
  if (key==='currency') return !value || isCurrency(value);
  return !value || isStyle(value);
}
function readDraft(): Partial<Record<DraftKey,string>> {
  try {
    const raw:unknown=JSON.parse(sessionStorage.getItem(draftKey)??'null');
    if(!raw||typeof raw!=='object')return {};
    const known=raw as Record<string,unknown>;
    return Object.fromEntries(safeDraftKeys.flatMap(key=>validDraftChoice(key,known[key])?[[key,known[key]]]:[]));
  } catch { return {}; }
}

export function mountTripPlanner(root: HTMLElement) {
  if (root.dataset.plannerReady) return;
  root.dataset.plannerReady = 'true';
  const locale = localeFromPath(location.pathname);
  const {copy:t, regions}=funnelCopy(locale);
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
  const field = <T extends HTMLInputElement|HTMLSelectElement>(name:string) => form.elements.namedItem(name) as T;
  const phone = field<HTMLInputElement>('phone');
  const name = field<HTMLInputElement>('name');
  const adults = field<HTMLInputElement>('adults');
  const children = field<HTMLInputElement>('children');
  const nights = field<HTMLInputElement>('nights');
  const city = field<HTMLInputElement>('departureCity');
  const budget = field<HTMLInputElement>('budget');
  const dates = field<HTMLInputElement>('dates');
  const currency = field<HTMLSelectElement>('currency');
  const style = field<HTMLSelectElement>('travelStyle');
  const consent = field<HTMLInputElement>('consent');
  const lastIndex=stepSections.length-1;

  let index = 0;
  let pending = false;
  let checking = false;
  let tourTitle = '';
  let regionManuallyChanged = false;
  const prefill = new URLSearchParams(location.search);
  let tourSlug = prefill.get('tour');
  if (!isSlug(tourSlug)) tourSlug = null;
  const draft=readDraft();
  const preferredRegion = prefill.get('region') ?? (tourSlug ? '' : draft.region ?? '');
  let linkedRegion = isRegion(preferredRegion) ? preferredRegion : null;
  const regionControls=Array.from(form.querySelectorAll<HTMLInputElement>('input[name=region]'));
  if(isRegion(preferredRegion)) regionControls.forEach(radio=>{radio.checked=radio.value===preferredRegion;});
  const urlAdults=prefill.get('adults');
  const urlChildren=prefill.get('children');
  const urlTravelers=prefill.get('travelers');
  if(urlAdults&&intInRange(urlAdults,1,30)){
    adults.value=urlAdults;
    children.value=urlChildren&&intInRange(urlChildren,0,29)&&Number(urlAdults)+Number(urlChildren)<=30?urlChildren:'0';
  } else if (urlTravelers&&intInRange(urlTravelers,1,30)){
    adults.value=urlTravelers;children.value='0';
  } else if (draft.adults && draft.children && Number(draft.adults)+Number(draft.children)<=30) {
    adults.value=draft.adults;children.value=draft.children;
  }
  const urlNights=prefill.get('nights');
  nights.value = urlNights && intInRange(urlNights,1,365) ? urlNights : draft.nights??'';
  city.value = (prefill.get('departureCity') ?? '').slice(0, city.maxLength);
  dates.value = (prefill.get('dates') ?? '').slice(0, dates.maxLength);
  budget.value = (prefill.get('budget') ?? '').slice(0, budget.maxLength);
  const urlCurrency=prefill.get('currency');
  currency.value=isCurrency(urlCurrency)?urlCurrency:draft.currency??'';
  const urlStyle=prefill.get('travelStyle');
  style.value=isStyle(urlStyle)?urlStyle:draft.travelStyle??'';
  const formData = () => new FormData(form);

  function saveDraft(){
    const values=formData();
    // Only fixed, non-identifying choices survive reload. Contact details,
    // free text and consent stay in the form for this document only.
    const shape=Object.fromEntries(safeDraftKeys.flatMap(key=>{const value=values.get(key);return validDraftChoice(key,value)?[[key,value]]:[];}));
    try { sessionStorage.setItem(draftKey,JSON.stringify(shape)); } catch { /* optional */ }
  }
  form.addEventListener('change',saveDraft);
  function setMessage(text: string) {
    message.textContent = text;
    message.hidden = !text;
  }
  function renderSummary() {
    summary.replaceChildren();
    const values = formData();
    const region = values.get('region');
    const travelStyle=values.get('travelStyle');
    const details = [
      [t.direction, isRegion(region) ? regions[region] : t.helpChoose],
      [t.tour, tourTitle],
      [t.departureCity, city.value.trim()],
      [t.dates, dates.value.trim() || t.flexible],
      [t.duration, describeNights(Number(nights.value),locale)],
      [t.adults, numberLabel(Number(adults.value),locale)],
      [t.children, numberLabel(Number(children.value),locale)],
      [t.budget, budget.value.trim() ? [budget.value.trim(),isCurrency(currency.value)?currencyLabel(currency.value,locale):''].filter(Boolean).join(' ') : t.discussBudget],
      [t.tripStyle, isStyle(travelStyle) ? t[travelStyle] : ''],
    ];
    details.forEach(([label, value]) => {
      if (!value) return;
      const row = add(summary, 'div');
      add(row, 'dt', label);
      add(row, 'dd', value);
    });
  }
  function showStep(step: number, focus = true) {
    index = Math.min(Math.max(step, 0), lastIndex);
    setMessage('');
    stepSections.forEach((section, i) => { section.hidden = i !== index; });
    progress.forEach((item, i) => {
      if (i === index) item.setAttribute('aria-current', 'step');
      else item.removeAttribute('aria-current');
      item.classList.toggle('at-step-passed', i < index);
    });
    const last = index === lastIndex;
    prev.hidden = index < 1;
    next.hidden = last;
    submit.hidden = !last;
    if (last) renderSummary();
    if (focus) {
      stepSections[index].querySelector('h2')?.focus({ preventScroll:false });
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        stepSections[index].animate([{opacity:.55,transform:'translateY(6px)'},{opacity:1,transform:'translateY(0)'}],
          { duration:210, easing:'cubic-bezier(.22,.61,.36,1)' });
      }
    }
  }
  function validate(step: number) {
    const section=stepSections[step];
    const fields = section.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input:not([name=website]),textarea,select');
    if (step === lastIndex) {
      const number = phone.value.trim();
      const digits = number.replace(/\D/g, '').length;
      phone.setCustomValidity(!number || !phonePattern.test(number) || digits < 7 || digits > 15 ? t.phoneError : '');
      name.setCustomValidity(name.value.trim().length < 2 ? t.nameError : '');
      consent.setCustomValidity(consent.checked?'':t.consentError);
    } else if(section.dataset.step==='party') {
      adults.setCustomValidity(!intInRange(adults.value,1,30) || !intInRange(children.value,0,29) || Number(adults.value)+Number(children.value)>30 ? t.partyError : '');
    }
    for (const input of fields) if (!input.reportValidity()) return false;
    return true;
  }
  [phone,name,consent].forEach(input=>input.addEventListener('input',()=>input.setCustomValidity('')));
  [adults,children].forEach(input=>input.addEventListener('input',()=>adults.setCustomValidity('')));
  regionControls.forEach(input=>input.addEventListener('change', () => {
    regionManuallyChanged = true;
    if (input.value !== linkedRegion && tourSlug) {
      // A different direction should not carry an unrelated selected tour.
      tourSlug = null;
      tourTitle = '';
      tourNote.hidden = true;
    }
  }));
  const advance=()=>{if(validate(index)){saveDraft();showStep(index+1);}};
  next.addEventListener('click', advance);
  prev.addEventListener('click', () => { if (!pending) {saveDraft();showStep(index - 1);} });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (pending) return;
    if (index < lastIndex) {advance();return;}
    if (!validate(index)) return;
    const partyStep=stepSections.findIndex(s=>s.dataset.step==='party');
    if(!validate(partyStep)){showStep(partyStep);setMessage(t.partyError);return;}
    const values = formData();
    const payload = {
      name: String(values.get('name') ?? '').trim(),
      phone: String(values.get('phone') ?? '').trim(),
      region: String(values.get('region') ?? ''),
      departureCity: city.value.trim(),
      dates: dates.value.trim(),
      nights:nights.value?Number(nights.value):null,
      adults:Number(adults.value), children:Number(children.value),
      travelers:Number(adults.value)+Number(children.value),
      budget:budget.value.trim(),
      currency:isCurrency(currency.value)?currency.value:'',
      travelStyle:isStyle(style.value)?style.value:'',
      consent: values.get('consent') === 'on',
      comment: String(values.get('comment') ?? '').trim(),
      website: String(values.get('website') ?? ''),
      ...(tourSlug ? { tourSlug } : {}),
    };
    pending = submit.disabled = prev.disabled = true;
    form.setAttribute('aria-busy', 'true');
    const buttonContents = Array.from(submit.childNodes);
    submit.textContent = t.sending;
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
        qs('[data-lead-reference]').textContent = funnelMessage(t.reference,{id:result.id});
        // Release customer data from the DOM after a confirmed database write.
        form.reset();
        summary.replaceChildren();
        try { sessionStorage.removeItem(draftKey); } catch { /* optional */ }
        form.hidden = true;
        done.hidden = false;
        done.querySelector('h2')?.focus();
        return;
      }
      if (response.status === 429) {
        setMessage(t.tooMany);
      } else if (response.status === 400 || response.status === 422) {
        const knownFields: Record<string, string> = { name:t.yourName, phone:t.phone, travelers:t.party, adults:t.adults, children:t.children, consent:t.consentName, tourSlug:t.tour, dates:t.dates, nights:t.nights, budget:t.budget, currency:t.currency, comment:t.notes, region:t.direction, departureCity:t.departureCity, travelStyle:t.tripStyle };
        const invalid = Object.keys(result?.error?.fields ?? {}).flatMap(key => Object.hasOwn(knownFields,key)?[knownFields[key]]:[]);
        setMessage(invalid.length ? funnelMessage(t.checkFields,{fields:invalid.join(', ')}) : t.checkData);
      } else {
        setMessage(t.leadError);
      }
    } catch {
      setMessage(t.leadNetwork);
    } finally {
      pending = submit.disabled = prev.disabled = false;
      form.removeAttribute('aria-busy');
      submit.replaceChildren(...buttonContents);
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
        void fetch('/api/v1/tours/' + encodeURIComponent(selectedSlug)+'?lang='+locale, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) })
          .then(response => !response.ok ? null : response.json() as Promise<{ tour?: unknown }>)
          .then(data => {
            if (!root.isConnected || tourSlug !== selectedSlug) return;
            if (!data || !isTour(data.tour)) {
              tourSlug = null;
              tourNote.textContent = t.tourUnavailable;
              tourNote.hidden = false;
              return;
            }
            tourTitle = data.tour.title;
            linkedRegion = data.tour.region;
            if (!regionManuallyChanged) {
              regionControls.forEach(radio => {radio.checked = radio.value === linkedRegion;});
            }
            tourNote.textContent = funnelMessage(t.aboutTour,{title:tourTitle});
            tourNote.hidden = false;
            if (index === lastIndex) renderSummary();
          }).catch(() => { if (tourSlug === selectedSlug) {tourSlug = null;tourNote.textContent=t.tourUnavailable;tourNote.hidden=false;} });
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
