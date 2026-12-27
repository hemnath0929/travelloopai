import { useState, useEffect, useRef } from 'react';
import { apiCall } from '../services/api';
import { CURRENCIES, money, groupActual } from '../utils/money';
const today = () => new Date(Date.now() - new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
export default function ActualExpenses({ trip, request = apiCall }) {
  const [rows,setRows] = useState([]), [busy,setBusy] = useState(true), [error,setError] = useState(''), [ready,setReady] = useState(false);
  const [form,setForm] = useState({category:'Transport', amount:'', currency:trip.currency_code || '', spent_on:today(), description:''});
  const key = useRef(null);
  const field = e => {key.current = null; setForm({...form,[e.target.name]:e.target.value});};
  const endpoint = '/trips/'+trip.id+'/actual-expenses';
  const refresh = async () => {
    const data = await request(endpoint); if (!Array.isArray(data)) throw Error('Invalid expense response');
    setRows(data); setReady(true);
  };
  useEffect(()=>{setBusy(true);setReady(false);setError('');refresh().catch(()=>setError('Actual expenses could not be loaded. Retry.')).finally(()=>setBusy(false));},[trip.id]);
  const submit = async e => {
    e.preventDefault(); if (busy || !ready) return;
    setBusy(true);setError('');
    try {
      key.current ||= crypto.randomUUID();
      await request(endpoint,{method:'POST',body:JSON.stringify({...form,client_id:key.current})});
      await refresh(); key.current=null;setForm(x=>({...x,amount:'',description:''}));
    } catch {setError('Could not confirm the save. Retry without changing the entry to avoid duplicates.');}
    finally {setBusy(false);}
  };
  const remove = async row => {
    if (!window.confirm('Remove this actual expense?')) return;
    setBusy(true);setError('');
    try {await request(endpoint+'/'+row.id,{method:'DELETE'});await refresh();}
    catch {setError('Could not confirm removal. Reload and retry.');}
    finally {setBusy(false);}
  };
  const totals=groupActual(rows), currency=trip.currency_code, limit=trip.total_budget;
  return <section className="glass rounded-2xl p-5 space-y-5">
    <div><p className="text-xs uppercase font-bold tracking-widest text-brand-600">Trip finances</p><h2 className="text-2xl font-bold text-gray-900">Actual expenses</h2><p className="text-sm text-gray-600 mt-1">Record only money you actually spent. Estimates remain separate.</p></div>
    {error && <p role="alert" className="p-3 rounded-xl bg-red-50 text-red-800">{error}</p>}
    {!ready && <button type="button" disabled={busy} onClick={()=>{setBusy(true);refresh().catch(()=>setError('Unable to load expenses.')).finally(()=>setBusy(false));}} className="underline text-brand-700">{busy?'Loading…':'Retry'}</button>}
    {ready && <><div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {Object.entries(totals).map(([code,total])=><div key={code} className="border rounded-xl p-4"><p className="text-sm text-gray-500">Spent ({code})</p><b className="text-xl">{money(total/100,code)}</b></div>)}
      {currency && limit!=null ? <div className="border rounded-xl p-4"><p className="text-sm text-gray-500">Remaining actual budget ({currency})</p><b className="text-xl">{money(limit-(totals[currency]||0)/100,currency)}</b><p className="text-xs text-gray-500">Only same-currency recorded expenses included.</p></div>:<p className="text-sm text-gray-500">Trip currency or budget not recorded. No combined remaining balance.</p>}
    </div>
    <form onSubmit={submit} className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-t pt-4">
      <label className="text-sm">Category<select name="category" value={form.category} onChange={field} className="block w-full border rounded-lg p-2">{['Transport','Accommodation','Food','Activities','Shopping','Other'].map(x=><option key={x}>{x}</option>)}</select></label>
      <label className="text-sm">Amount<input required min="0.01" max="1000000000" step={["JPY","KRW","VND","IDR"].includes(form.currency)?"1":"0.01"} type="number" inputMode="decimal" name="amount" value={form.amount} onChange={field} className="block w-full border rounded-lg p-2"/></label>
      <label className="text-sm">Currency<select aria-label="Currency" required name="currency" value={form.currency} onChange={field} className="block w-full border rounded-lg p-2"><option value="">Choose currency</option>{CURRENCIES.map(x=><option key={x}>{x}</option>)}</select></label>
      <label className="text-sm">Spent on<input required name="spent_on" type="date" value={form.spent_on} onChange={field} className="block w-full border rounded-lg p-2"/></label>
      <label className="sm:col-span-2 text-sm">Description (optional)<input maxLength={300} name="description" value={form.description} onChange={field} className="block w-full border rounded-lg p-2"/></label>
      <button disabled={busy} className="sm:col-span-2 bg-brand-600 hover:bg-brand-700 text-white font-bold rounded-xl p-3 disabled:opacity-50">{busy?'Saving…':'Record expense'}</button>
    </form>
    <div className="space-y-2"><h3 className="font-bold">Expense history</h3>{rows.length===0 && <p className="text-sm text-gray-500">No actual expenses recorded.</p>}{rows.map(x=><div key={x.id} className="flex flex-wrap items-center justify-between gap-2 border rounded-xl p-3"><div><p className="font-semibold">{x.category}</p><p className="text-xs text-gray-500">{x.spent_on}{x.description?' · '+x.description:''}</p></div><div className="text-right"><b>{money(x.amount,x.currency)}</b><button disabled={busy} onClick={()=>remove(x)} className="block text-red-600 text-xs underline">Remove</button></div></div>)}</div></>}
  </section>;
}
