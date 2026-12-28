import React from 'react';
import {createRoot} from 'react-dom/client';
import DayPlanner from '../src/components/DayPlanner';
import ActualExpenses from '../src/components/ActualExpenses';
import SmartMap from '../src/components/SmartMap';
import '../src/index.css';
const request = async (endpoint,options={}) => {
  const r=await fetch('/qa-api'+endpoint,{...options,headers:{'Content-Type':'application/json'}});
  if(!r.ok){const e=new Error('QA API '+r.status);e.status=r.status;throw e;}return r.json();
};
const mode=new URLSearchParams(location.search).get('mode');
createRoot(document.getElementById('root')).render(<main className="max-w-2xl mx-auto p-3 sm:p-6"><p className="text-sm font-semibold text-gray-600 pb-3">TravelLoop · isolated QA fixture (not a live trip)</p>{mode==='map'?<SmartMap city='Fixture Town' request={request}/>:mode==='expenses'?<ActualExpenses trip={{id:1,total_budget:2000,currency_code:'INR'}} request={request}/>:<DayPlanner trip={{id:1,start_date:"2027-01-01",end_date:"2027-01-02"}} request={request}/>}</main>);
