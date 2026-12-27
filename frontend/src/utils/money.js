export const CURRENCIES = ['INR','USD','EUR','GBP','JPY','CNY','AED','SGD','THB','AUD','CAD','MYR','IDR','KRW','VND'];
export const money = (value, currency) => {
  try { return new Intl.NumberFormat(undefined,{style:'currency',currency}).format(value); }
  catch { return String(value) + ' ' + (currency || '(currency unknown)'); }
};
export const groupActual = rows => rows.reduce((totals, x) => {
  const minor = Number(Math.round(Number(x.amount) * 100));
  if (Number.isSafeInteger(minor) && minor >= 0) totals[x.currency] = (totals[x.currency] || 0) + minor;
  return totals;
}, Object.create(null));
