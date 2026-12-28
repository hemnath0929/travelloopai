import React,{useState} from 'react';
import {MemoryRouter,Routes,Route} from 'react-router-dom';
import {createRoot} from 'react-dom/client';
import DayPlanner from '../src/components/DayPlanner';
import ActualExpenses from '../src/components/ActualExpenses';
import SmartMap from '../src/components/SmartMap';
import CurrentWeather from '../src/components/CurrentWeather';
import TripDetails from '../src/pages/TripDetails';
import CreateTrip from '../src/pages/CreateTrip';
import '../src/index.css';
const request = async (endpoint,options={}) => {
  const r=await fetch('/qa-api'+endpoint,{...options,headers:{'Content-Type':'application/json'}});
  if(!r.ok){const e=new Error('QA API '+r.status);e.status=r.status;throw e;}return r.json();
};
const mode=new URLSearchParams(location.search).get('mode');
function WeatherFixture({enabled}){
  const [city,setCity]=useState('Fixture Town');
  // The QA transport intentionally ignores cancellation so late-response
  // protection is exercised without a live weather request.
  const weatherRequest=url=>fetch('/qa-api/weather?upstream='+encodeURIComponent(url));
  return <><button onClick={()=>setCity('Other Town')}>Switch destination</button><CurrentWeather cities={city} enabled={enabled} request={weatherRequest}/></>;
}
createRoot(document.getElementById('root')).render(<main className="max-w-2xl mx-auto p-3 sm:p-6"><p className="text-sm font-semibold text-gray-600 pb-3">TravelLoop · isolated QA fixture (not a live trip)</p>{mode==='create'?<MemoryRouter><CreateTrip session={{user:{id:'fixture'}}}/></MemoryRouter>:mode==='weather'||mode==='weather-disabled'?<WeatherFixture enabled={mode==='weather'}/>:mode==='trip'?<MemoryRouter initialEntries={['/trip/1']}><Routes><Route path='/trip/:id' element={<TripDetails request={request}/>}/></Routes></MemoryRouter>:mode==='map'?<SmartMap city='Fixture Town' request={request}/>:mode==='expenses'?<ActualExpenses trip={{id:1,total_budget:2000,currency_code:'INR'}} request={request}/>:<DayPlanner trip={{id:1,start_date:"2027-01-01",end_date:"2027-01-02"}} request={request}/>}</main>);
