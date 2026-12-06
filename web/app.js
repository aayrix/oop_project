'use strict';

let state={users:[],drivers:[],rides:[],requests:[],reports:[],locations:[]};
let rideMap=null,pickupMarker=null,destinationMarker=null,driverMarkers=[],searchCircles=[],activeRoute=null,tripRoute=null,routeTimer=null,tripRouteInfo=null,tripRouteToken=0,driverRouteToken=0;
let selectedDriverEta=8,activeRideMap=null,activeRideMarker=null,activeRideTimer=null,countdownInterval=null,arrivedSyncId=null;
let pickupPoint=null,destinationPoint=null,livePickup=false;
let offerSearch=null;
let voiceEnabled=localStorage.getItem('smartride_voice')!=='false';
let lastOfferSpeech='';
let adminReportFilter='All',adminDriverQuery='';
let session={role:'passenger',userId:null,driverId:null,adminId:null,adminToken:null,adminName:null,adminEmail:null}; let page='home'; let selectedVehicle='Car';
async function api(path,data){const response=await fetch('/api/'+path,{method:data?'POST':'GET',headers:data?{'Content-Type':'application/json'}:{},body:data?JSON.stringify(data):undefined});const result=await response.json();if(!response.ok)throw new Error(result.error||'Request failed.');return result;}
async function refreshData(){state=await api('bootstrap');}
const app=document.querySelector('#app');
const money=n=>'Rs. '+Number(n||0).toLocaleString('en-PK',{maximumFractionDigits:0});
function etaForDistance(km){return Math.max(2,Math.min(40,Math.ceil(Math.max(0,Number(km)||0)*1.5+1)));}
const dateToday=()=>new Intl.DateTimeFormat('en-PK',{day:'2-digit',month:'short',year:'numeric'}).format(new Date());
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const user=()=>state.users.find(u=>u.id===session.userId);
const driver=()=>state.drivers.find(d=>d.id===session.driverId);
function initials(name='Guest'){return name.split(/\s+/).map(x=>x[0]).slice(0,2).join('').toUpperCase();}
function updateVoiceUi(speaking=false){
  const btn=document.querySelector('#voice-toggle'),label=document.querySelector('#voice-label'),icon=btn?.querySelector('.voice-icon');
  if(btn){
    btn.classList.toggle('is-muted',!voiceEnabled);
    btn.classList.toggle('is-speaking',voiceEnabled&&speaking);
    btn.setAttribute('aria-pressed',String(voiceEnabled));
  }
  if(label)label.textContent=voiceEnabled?(speaking?'Speaking…':'Voice on'):'Voice muted';
  if(icon)icon.textContent=voiceEnabled?'🔊':'🔇';
  const bar=document.querySelector('#offer-voice-bar'),barText=document.querySelector('#offer-voice-text');
  if(bar){
    bar.classList.toggle('is-muted',!voiceEnabled);
    bar.classList.toggle('is-speaking',voiceEnabled&&speaking);
  }
  if(barText){
    barText.textContent=!voiceEnabled?'Voice announcements muted':speaking?'Announcing price, distance, rating & ETA…':'Offer announced aloud';
  }
}
function primeVoice(){
  if('speechSynthesis' in window){try{window.speechSynthesis.resume();}catch(_){}}
}
function stopOfferVoice(){
  if('speechSynthesis' in window){try{window.speechSynthesis.cancel();}catch(_){}}
  updateVoiceUi(false);
}
function speakOfferText(text){
  lastOfferSpeech=text;
  if(!voiceEnabled||!('speechSynthesis' in window)||!text){updateVoiceUi(false);return;}
  try{
    window.speechSynthesis.cancel();
    const utter=new SpeechSynthesisUtterance(text);
    const voices=window.speechSynthesis.getVoices();
    const english=voices.find(v=>/^en[-_]/i.test(v.lang))||voices.find(v=>/^en/i.test(v.lang));
    if(english)utter.voice=english;
    utter.lang='en-US';
    utter.rate=1;
    utter.pitch=1;
    utter.onstart=()=>updateVoiceUi(true);
    utter.onend=()=>updateVoiceUi(false);
    utter.onerror=()=>updateVoiceUi(false);
    window.speechSynthesis.speak(utter);
  }catch(_){updateVoiceUi(false);}
}
function buildOfferSpeech(d,fare,eta){
  return `A new ride offer has appeared from ${d.name}. Price ${Math.round(fare)} rupees. Distance ${d.pickupDistance.toFixed(1)} kilometers away. Driver rating ${d.rating.toFixed(1)} out of 5. Approximate arrival time ${eta} minutes.`;
}
function setPage(next){if(next!=='book'&&routeTimer){clearInterval(routeTimer);routeTimer=null;}page=next;document.querySelectorAll('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.page===next));document.querySelector('#page-crumb').textContent=({home:'Overview',book:'Book a ride',history:'Ride history',profile:'My profile',driver:'Driver portal',admin:'Admin overview',login:'Passenger login',register:'Create account'})[next]||'Overview';render();window.scrollTo({top:0,behavior:'smooth'});}
function notify(message){const t=document.querySelector('#toast');t.textContent=message;t.classList.add('show');clearTimeout(notify.timer);notify.timer=setTimeout(()=>t.classList.remove('show'),2600);}
function updateUserBar(){const u=user(),d=driver(),adminLabel=session.role==='admin'?(session.adminName||'Salman (Admin)'):null,init=initials(u?.name||d?.name||adminLabel||'Account');document.querySelector('#sidebar-user').textContent=u?.name||d?.name||adminLabel||'Guest account';document.querySelector('#sidebar-role').textContent=d?'Driver':u?'Passenger':session.role==='admin'?(session.adminEmail||'Administrator'):'Passenger';const topAvatar=document.querySelector('#topbar-avatar'),sideAvatar=document.querySelector('#sidebar-avatar');if(topAvatar)topAvatar.textContent=init;if(sideAvatar)sideAvatar.textContent=init;updateVoiceUi(false);}
function pageHead(kicker,title,subtitle,extra=''){return `<div class="page-heading"><div><div class="eyebrow">${kicker}</div><h1>${title}</h1><p>${subtitle}</p></div>${extra}</div>`;}
function stat(icon,title,value,note=''){return `<div class="stat-card"><span class="stat-icon">${icon}</span><div><small>${title}</small><strong>${value}</strong>${note?`<div class="stat-note">${note}</div>`:''}</div></div>`;}
function routeSummary(r){return `<div class="ride-route"><span class="route-dots"><i></i><b></b><i></i></span><span><strong>${esc(r.pickup)}</strong><small>${esc(r.dropoff)}</small></span></div>`;}
function activeRideForUser(){const u=user();return u?state.rides.find(r=>r.userId===u.id&&['Active','Arrived','In Progress'].includes(r.status)):null;}
function rideRows(rides,allowReport=false){if(!rides.length)return `<div class="empty-state"><strong>No rides to show yet</strong>Your confirmed trips will appear here.</div>`;return `<div class="ride-list">${rides.slice().reverse().map(r=>{const d=state.drivers.find(x=>x.id===r.driverId),status=r.status||'Completed';const badgeClass=['Active','Arrived','In Progress'].includes(status)?'badge-active':status==='Cancelled'?'badge-cancelled':'';return `<div class="ride-row">${routeSummary(r)}<div class="ride-driver"><strong>${esc(d?.name||'SmartRide driver')}</strong><small>${esc(r.vehicle)} · ${esc(r.distance)} km</small></div><div class="ride-date">${esc(r.date)}</div><div class="ride-status-col"><div class="ride-fare">${money(r.fare)}</div><span class="badge ${badgeClass}">${esc(status)}</span>${allowReport&&d?`<button class="text-link report-link" type="button" data-action="open-report-driver" data-driver-id="${d.id}">Report driver</button>`:''}</div></div>`;}).join('')}</div>`;}
function activeRidePanel(ride){
  const d=state.drivers.find(x=>x.id===ride.driverId);
  const approachingDone=ride.status==='Active'&&ride.arrivalAt&&new Date(ride.arrivalAt).getTime()<=Date.now();
  const isArrived=ride.status==='Arrived'||approachingDone;
  const isInProgress=ride.status==='In Progress';
  const tripDone=isInProgress&&ride.tripEndsAt&&new Date(ride.tripEndsAt).getTime()<=Date.now();
  const step1=isArrived||isInProgress?'is-done':'is-current';
  const step2=isInProgress?'is-done':isArrived?'is-current':'';
  const step3=isInProgress?'is-current':'';
  let eyebrow='YOUR DRIVER IS ON THE WAY',title=`${esc(d?.name||'Your driver')} is approaching`,timerLabel='ESTIMATED ARRIVAL',timerText='--:--',statusMsg='Driver location is updating on the map.',actions=`<button class="button button-small" data-action="fast-forward-arrival" data-ride-id="${ride.id}">⚡ Fast-forward demo</button><button class="button button-outline button-small" data-action="cancel-active-ride" data-ride-id="${ride.id}">Cancel current ride</button>`;
  if(isArrived){
    eyebrow='DRIVER HAS ARRIVED';
    title=`${esc(d?.name||'Your driver')} is waiting at pickup`;
    timerLabel='PICKUP STATUS';
    timerText='Waiting';
    statusMsg=`Driver is waiting at ${esc(ride.pickup)}. Sit in the car and tap Start ride.`;
    actions=`<button class="button button-small button-start-ride" data-action="start-ride" data-ride-id="${ride.id}">🚘 I'm in the car — Start ride</button><button class="button button-outline button-small" data-action="cancel-active-ride" data-ride-id="${ride.id}">Cancel current ride</button>`;
  }else if(isInProgress){
    eyebrow=tripDone?'DESTINATION REACHED':'RIDE IN PROGRESS';
    title=tripDone?`Arrived at ${esc(ride.dropoff)}`:`Heading to ${esc(ride.dropoff)}`;
    timerLabel='ESTIMATED DROP-OFF';
    timerText=tripDone?'Arrived':'--:--';
    statusMsg=tripDone?`You have arrived at ${esc(ride.dropoff)}. Complete your ride to finish.`:`Moving along route from ${esc(ride.pickup)} to ${esc(ride.dropoff)}.`;
    actions=tripDone
      ?`<button class="button button-small button-complete-ride" data-action="complete-ride" data-ride-id="${ride.id}">✓ Complete ride</button><button class="button button-outline button-small" data-action="cancel-active-ride" data-ride-id="${ride.id}">Cancel ride</button>`
      :`<button class="button button-small" data-action="fast-forward-arrival" data-ride-id="${ride.id}">⚡ Fast-forward trip</button><button class="button button-outline button-small" data-action="cancel-active-ride" data-ride-id="${ride.id}">Cancel current ride</button>`;
  }
  return `<section class="active-ride-panel">
    <div class="active-ride-head">
      <div>
        <div class="eyebrow">${eyebrow}</div>
        <h2>${title}</h2>
        <p>${esc(ride.pickup)} → ${esc(ride.dropoff)} · ${Number(ride.distance).toFixed(1)} km · ${money(ride.fare)}</p>
      </div>
      <div class="arrival-timer ${isArrived?'is-waiting':''}"><small>${timerLabel}</small><strong id="active-countdown">${timerText}</strong></div>
    </div>
    <div class="ride-stepper" aria-label="Ride progress">
      <div class="step-pill ${step1}"><i>1</i><span>Driver en route</span></div>
      <div class="step-pill ${step2}"><i>2</i><span>Waiting at pickup</span></div>
      <div class="step-pill ${step3}"><i>3</i><span>On trip to destination</span></div>
    </div>
    ${d?`<div class="active-driver-bar"><div><strong>${esc(d.name)}</strong> <span>· ★ ${d.rating.toFixed(1)} · ${esc(d.vehicle)} (${esc(d.plate)})</span></div><span>📞 ${esc(d.phone)}</span></div>`:''}
    <div id="active-ride-map" aria-label="Map showing your active ride"></div>
    <div class="active-ride-bottom"><span id="active-ride-status">${statusMsg}</span><div class="active-ride-actions">${actions}</div></div>
  </section>`;
}
function homePage(){const u=user(),rides=u?state.rides.filter(r=>r.userId===u.id):[],active=activeRideForUser();return `${pageHead('PASSENGER SPACE',u?`Welcome back, ${esc(u.name.split(' ')[0])}`:'Your next ride starts here','A smoother way to get where you need to go.',`<div class="date-label">${dateToday()}</div>`)}
  ${active?activeRidePanel(active):`<div class="welcome-layout"><section class="hero"><div class="hero-content"><div class="eyebrow">SMARTER CITY TRAVEL</div><h2>Go your way.<br>We'll get you there.</h2><p>Find a reliable ride across Peshawar with upfront fares and local drivers you can trust.</p><button class="button button-light" data-action="book">Book a ride <span>→</span></button></div><svg class="hero-art" viewBox="0 0 360 250" fill="none" aria-hidden="true"><path d="M-10 196C53 155 92 222 154 175c60-46 82-3 132-63 30-36 52-62 91-73" stroke="#a3d7af" stroke-opacity=".43" stroke-width="2" stroke-dasharray="5 7"/><path d="M-9 218c66-45 100 21 166-25 67-46 80-5 135-63 35-38 52-64 93-73" stroke="#a3d7af" stroke-opacity=".17" stroke-width="1"/><circle cx="276" cy="110" r="23" fill="#e9f5ee" fill-opacity=".13"/><circle cx="276" cy="110" r="9" fill="#d6f1dc"/><path d="M269 110c0-4 3-7 7-7s7 3 7 7-7 11-7 11-7-7-7-11Z" fill="#fff"/><circle cx="66" cy="190" r="6" fill="#b1e4bd"/></svg></section>
  <section class="route-card"><div class="route-card-head"><strong>Where to?</strong><span>Quick booking</span></div><div class="route-fields"><div class="field"><label>Pickup</label><input id="quick-pickup" list="pickup-locations" placeholder="Choose pickup point"></div><div class="field"><label>Drop-off</label><input id="quick-dropoff" list="destination-locations" placeholder="Where are you going?"></div></div><button class="button" data-action="quick-book">Find a ride <span>→</span></button><datalist id="pickup-locations"><option value="Use my current location">${(state.locations||[]).map(x=>`<option value="${esc(x)}">`).join('')}</datalist><datalist id="destination-locations">${(state.locations||[]).map(x=>`<option value="${esc(x)}">`).join('')}</datalist></section></div>`}
  <div class="stats-grid">${stat('↗','Total trips',rides.filter(r=>r.status==='Completed').length,'Your journey count')}${stat('◉','Total spend',money(rides.filter(r=>r.status==='Completed').reduce((a,r)=>a+r.fare,0)),'Across completed rides')}${stat('✦','Top rated driver',state.drivers.length?Math.max(...state.drivers.map(d=>d.rating)).toFixed(1)+' / 5':'—','Community rated')}${stat('⌖','Drivers online',state.drivers.filter(d=>d.available).length,'Ready for your next trip')}</div>
  <div class="section-title"><h3>Recent rides</h3><button class="text-link" data-action="history">View all rides →</button></div>${rideRows(rides.slice(-3),Boolean(u))}`;}
function historyPage(){const u=user();const rides=u?state.rides.filter(r=>r.userId===u.id):[];return `${pageHead('YOUR JOURNEYS','Ride history','Your SmartRide trips and driver report options, all in one place.')}<div class="panel"><div class="panel-subtitle">${rides.length} ${rides.length===1?'ride':'rides'} recorded</div>${rideRows(rides,Boolean(u))}</div>`;}
function profilePage(){const u=user();if(!u)return authPage('login');const rides=state.rides.filter(r=>r.userId===u.id);return `${pageHead('ACCOUNT SETTINGS','My profile','Manage your passenger details and account activity.')}<div class="profile-grid"><section class="profile-card"><div class="profile-big">${initials(u.name)}</div><h3>${esc(u.name)}</h3><p>SmartRide passenger</p><button class="button button-outline button-small" style="margin-top:17px" data-action="logout">Sign out</button></section><section class="profile-details"><div class="eyebrow">PERSONAL INFORMATION</div><div class="detail-row"><span>Full name</span><strong>${esc(u.name)}</strong></div><div class="detail-row"><span>Email address</span><strong>${esc(u.email)}</strong></div><div class="detail-row"><span>Phone number</span><strong>${esc(u.phone)}</strong></div><div class="detail-row"><span>City</span><strong>${esc(u.city)}</strong></div><div class="detail-row"><span>Ride history</span><strong>${rides.length} ${rides.length===1?'ride':'rides'}</strong></div><div class="detail-row"><span>Total spent</span><strong>${money(rides.filter(r=>r.status==='Completed').reduce((a,r)=>a+r.fare,0))}</strong></div></section></div>`;}
function bookingPage(){return `${pageHead('PLAN YOUR JOURNEY','Book a ride','Tell us where you are going and choose a vehicle.')}<div class="ride-page-grid"><section class="panel map-panel"><div class="map-heading"><div><h3>Peshawar live map</h3><div class="panel-subtitle">Set a pickup pin, view nearby drivers, and track your selected driver.</div></div><button class="button button-outline button-small" id="locate-me">◎ Use my live location</button></div><div id="map-status" class="map-status"><span class="status-dot"></span>Map ready · choose pickup and drop-off</div><div id="ride-map" role="application" aria-label="Interactive map of Peshawar"></div><div class="map-legend"><span><i class="legend-pickup"></i>Pickup</span><span><i class="legend-driver"></i>Sample nearby driver</span><span>Click map to place pickup pin</span></div></section><section class="panel booking-panel"><h3>Trip details</h3><div class="panel-subtitle">Choose your route and preferred ride type.</div><div class="booking-form"><div class="form-grid"><div class="field"><label>Pickup location</label><input id="pickup" list="pickup-locations" placeholder="e.g. University of Peshawar"></div><div class="field"><label>Drop-off location</label><input id="dropoff" list="destination-locations" placeholder="e.g. Saddar Bazaar"></div><datalist id="pickup-locations"><option value="Use my current location">${(state.locations||[]).map(x=>`<option value="${esc(x)}">`).join('')}</datalist><datalist id="destination-locations">${(state.locations||[]).map(x=>`<option value="${esc(x)}">`).join('')}</datalist><div class="field"><label>Estimated route (km)</label><input id="distance" type="number" min="1" max="200" step="0.1" value="8" readonly aria-describedby="distance-help"><small id="distance-help" class="muted">Calculated from the map pins along roads.</small></div><div class="field"><label>Your offer (Rs.)</label><input id="offer" type="number" min="1" placeholder="Optional, suggested fare shown"></div></div><div><div class="field"><label>Choose a vehicle</label></div><div class="vehicle-options" style="margin-top:8px">${[['Bike','🏍','Quick & nimble'],['Car','🚘','Comfortable'],['Rickshaw','🛺','Room for more']].map(([v,i,desc])=>`<button class="vehicle-option ${selectedVehicle===v?'active':''}" data-vehicle="${v}"><span>${i}</span><strong>${v}</strong><small>${desc}</small></button>`).join('')}</div></div><div class="fare-estimate"><span>Estimated fare for <b id="distance-label">8 km</b></span><strong id="suggested-fare">${money(8*58+35)}</strong></div><button class="button" data-action="find-drivers">Find available drivers <span>→</span></button></div><aside class="panel how-panel"><h3>How booking works</h3><div class="panel-subtitle">A few steps, then you are on your way.</div><div class="detail-row"><span>01</span><strong>Set your pickup and destination</strong></div><div class="detail-row"><span>02</span><strong>Compare drivers and upfront fares</strong></div><div class="detail-row"><span>03</span><strong>Confirm your ride and travel safe</strong></div><div class="notice">Fares are estimated using vehicle type and road distance. Your ride is recorded when you confirm a driver.</div></aside></section></div>`;}
function authPage(mode){const create=mode==='register';return `${pageHead(create?'NEW PASSENGER':'PASSENGER ACCESS',create?'Create your account':'Welcome to SmartRide',create?'Join your city’s trusted ride community.':'Sign in to book rides and see your trip history.')}<div class="panel" style="max-width:510px"><form id="auth-form" class="booking-form">${create?`<div class="field"><label>Full name</label><input name="name" required minlength="2" placeholder="Your name"></div>`:''}<div class="field"><label>Email address</label><input name="email" type="email" required placeholder="you@example.com"></div>${create?`<div class="field"><label>Phone number</label><input name="phone" required placeholder="+92 300 1234567"></div><div class="field"><label>City</label><input name="city" required value="Peshawar"></div>`:''}<div class="field"><label>Password</label><input name="password" type="password" minlength="8" required placeholder="At least 8 characters"></div><p class="form-error" id="auth-error"></p><button class="button">${create?'Create passenger account':'Sign in'}</button><button class="text-link" type="button" data-action="switch-auth">${create?'Already registered? Sign in':'New to SmartRide? Create an account'}</button></form></div>`;}
function driverPage(){const d=driver();if(!d)return `${pageHead('DRIVER SPACE','Driver portal','Manage your driver availability and ride earnings.')}<div class="panel" style="max-width:500px"><form id="driver-form" class="booking-form"><div class="field"><label>Driver ID</label><input name="id" type="number" required placeholder="For example 101"></div><div class="field"><label>Password</label><input name="password" type="password" required placeholder="Driver password"></div><p class="form-error" id="driver-error"></p><button class="button">Sign in to driver portal</button><small class="muted">Demo fleet: IDs 101–150. Password pattern: driver@ID.</small></form></div>`;const requests=(state.requests||[]).filter(r=>r.driverId===d.id);const requestCards=requests.map(r=>`<article class="request-card"><div class="request-card-top"><div><strong>${esc(r.passenger)}</strong><small>Request #${r.id} · ${esc(r.date)}</small></div><span class="badge" style="${r.status==='Pending'?'':'background:#f1f2f1;color:#89928b'}">${esc(r.status)}</span></div><div class="request-route">${esc(r.pickup)} <b>→</b> ${esc(r.dropoff)}</div><div class="request-card-bottom"><span>${Number(r.distance).toFixed(1)} km · offer <strong>${money(r.offer)}</strong></span>${r.status==='Pending'?`<span><button class="button button-small" data-action="accept-request" data-request-id="${r.id}">Accept</button> <button class="button button-outline button-small" data-action="decline-request" data-request-id="${r.id}">Decline</button></span>`:''}</div></article>`).join('');return `${pageHead('DRIVER SPACE','Good to see you, '+esc(d.name.split(' ')[0]),'Your driver overview and availability at a glance.',`<button class="button button-outline button-small" data-action="logout">Sign out</button>`)}<div class="driver-dashboard"><section class="driver-hero"><div class="eyebrow">DRIVER STATUS</div><h2>${d.available?'You are online':'You are offline'}</h2><p>${d.available?'Passengers can now find you for trips in your area.':'Go online when you are ready to accept new trips.'}</p><button class="button button-light" data-action="toggle-driver">${d.available?'Go offline':'Go online'}</button></section><div class="driver-stat-grid">${stat('↗','Completed rides',d.rides)}${stat('Rs','Total earnings',money(d.earned))}${stat('✦','Your rating',d.rating.toFixed(1)+' / 5')}${stat('⌖','Vehicle',d.vehicle,d.plate)}</div></div><div class="section-title"><h3>Ride requests</h3><span class="badge">${requests.filter(r=>r.status==='Pending').length} pending · demo inbox</span></div><div class="request-list">${requestCards||'<div class="empty-state">No requests right now.</div>'}</div><div class="section-title"><h3>Your recent trips</h3></div>${rideRows(state.rides.filter(r=>r.driverId===d.id).slice(-4))}`;}
function adminDriverRowsHtml(){
  const q=adminDriverQuery.trim().toLowerCase();
  const reports=state.reports||[];
  const list=state.drivers.filter(d=>!q||d.name.toLowerCase().includes(q)||String(d.id).includes(q)||d.vehicle.toLowerCase().includes(q)||d.plate.toLowerCase().includes(q));
  if(!list.length)return `<tr><td colspan="7"><div class="empty-state">No drivers match "${esc(adminDriverQuery)}".</div></td></tr>`;
  return list.map(d=>{
    const openCount=reports.filter(r=>r.driverId===d.id&&r.status==='Open').length;
    const totalCount=reports.filter(r=>r.driverId===d.id).length;
    return `<tr><td><strong>${esc(d.name)}</strong><br><span class="muted">D-${d.id} · ${esc(d.city)}</span></td><td>${esc(d.vehicle)} · ${esc(d.plate)}</td><td>★ ${d.rating.toFixed(1)}</td><td>${d.rides}</td><td>${totalCount?`<span class="badge ${openCount?'badge-cancelled':''}">${totalCount} (${openCount} open)</span>`:'<span class="muted">0</span>'}</td><td><span class="badge ${d.available?'':'badge-cancelled'}">${d.available?'Online':'Offline'}</span></td><td><button class="button button-outline button-small" data-action="admin-toggle-driver" data-driver-id="${d.id}" data-next="${d.available?0:1}">${d.available?'Suspend':'Activate'}</button></td></tr>`;
  }).join('');
}
function adminPage(){
  if(session.role!=='admin'||!session.adminToken){
    return `${pageHead('ADMINISTRATION','Admin sign in','Sign in with your SQLite administrator account to manage users and driver reports.')}<div class="panel" style="max-width:500px"><form id="admin-form" class="booking-form"><div class="field"><label>Admin email</label><input name="email" type="email" required placeholder="p250714@pwr.nu.edu.pk"></div><div class="field"><label>Password</label><input name="password" type="password" required placeholder="Enter admin password"></div><p class="form-error" id="admin-error"></p><button class="button">Sign in to admin controls</button><small class="muted">Admin credentials: p250714@pwr.nu.edu.pk / Salman123</small></form></div>`;
  }
  const revenue=state.rides.reduce((a,r)=>a+r.fare,0);
  const reports=state.reports||[];
  const openReports=reports.filter(r=>r.status==='Open').length;
  const filteredReports=adminReportFilter==='All'?reports:reports.filter(r=>r.status===adminReportFilter);
  const reportCards=filteredReports.map(r=>{
    const d=state.drivers.find(x=>x.id===r.driverId);
    const statusCls=r.status==='Open'?'badge-cancelled':r.status==='Reviewed'?'badge-active':'';
    return `<article class="request-card admin-report-card">
      <div class="request-card-top">
        <div><strong>${esc(d?.name||'Driver #'+r.driverId)} <span class="muted">(D-${r.driverId} · ${esc(d?.vehicle||'')} ${esc(d?.plate||'')})</span></strong><small>Reported by ${esc(r.reporterName)} · ${esc(r.date)}</small></div>
        <span class="badge ${statusCls}">${esc(r.status)}</span>
      </div>
      <div class="report-category-row"><span class="report-cat-pill">${esc(r.category)}</span>${d?`<span class="muted">Driver is currently <b>${d.available?'Online':'Offline'}</b></span>`:''}</div>
      <p class="report-details">${esc(r.details)}</p>
      ${r.adminNote?`<div class="report-admin-note"><strong>Admin note:</strong> ${esc(r.adminNote)}</div>`:''}
      <div class="request-card-bottom admin-report-actions">
        <div class="admin-action-group">
          ${r.status!=='Reviewed'?`<button class="button button-outline button-small" data-action="admin-report-status" data-report-id="${r.id}" data-status="Reviewed">Mark reviewed</button>`:''}
          ${r.status!=='Resolved'?`<button class="button button-small" data-action="admin-report-status" data-report-id="${r.id}" data-status="Resolved">Resolve</button>`:''}
          ${r.status==='Resolved'?`<button class="button button-outline button-small" data-action="admin-report-status" data-report-id="${r.id}" data-status="Open">Reopen</button>`:''}
        </div>
        ${d?`<button class="button button-outline button-small ${d.available?'btn-danger-outline':''}" data-action="admin-toggle-driver" data-driver-id="${d.id}" data-next="${d.available?0:1}">${d.available?'Suspend driver':'Activate driver'}</button>`:''}
      </div>
    </article>`;
  }).join('');
  const userRows=state.users.map(u=>{
    const userRides=state.rides.filter(r=>r.userId===u.id).length;
    return `<tr><td><strong>${esc(u.name)}</strong><br><span class="muted">U-${u.id}</span></td><td>${esc(u.email)}</td><td>${esc(u.phone)}<br><span class="muted">${esc(u.city)}</span></td><td>${userRides}</td><td>${esc(u.createdAt||'—')}</td><td><button class="button button-outline button-small btn-danger-outline" data-action="admin-delete-user" data-user-id="${u.id}" data-user-name="${esc(u.name)}" data-ride-count="${userRides}">Delete user</button></td></tr>`;
  }).join('');
  return `${pageHead('ADMINISTRATION','Admin control center',`Signed in as ${esc(session.adminName||'Salman (Admin)')} (${esc(session.adminEmail||'p250714@pwr.nu.edu.pk')})`,`<button class="button button-outline button-small" data-action="logout">Sign out of admin</button>`)}
  <div class="stats-grid">${stat('◎','Registered users',state.users.length,'SQLite passenger accounts')}${stat('⌖','Fleet drivers',state.drivers.length,`${state.drivers.filter(d=>d.available).length} currently online`)}${stat('⚑','Driver reports',openReports,`${reports.length} total reports`)}${stat('Rs','Ride revenue',money(revenue),`${state.rides.length} total bookings`)}</div>

  <div class="section-title"><h3>Registered users</h3><span class="badge">${state.users.length} accounts</span></div>
  <div class="table-wrap"><table class="data-table"><thead><tr><th>User</th><th>Email</th><th>Contact &amp; City</th><th>Rides</th><th>Joined</th><th>Admin action</th></tr></thead><tbody>${userRows||`<tr><td colspan="6"><div class="empty-state"><strong>No registered passengers yet</strong>Accounts created by passengers appear here.</div></td></tr>`}</tbody></table></div>

  <div class="section-title"><h3>Driver reports</h3><div class="filter-pills">${['All','Open','Reviewed','Resolved'].map(s=>`<button class="filter-pill ${adminReportFilter===s?'active':''}" data-action="admin-report-filter" data-filter="${s}">${s} (${s==='All'?reports.length:reports.filter(r=>r.status===s).length})</button>`).join('')}</div></div>
  <div class="request-list">${reportCards||'<div class="empty-state"><strong>No reports in this view</strong>Driver reports submitted by passengers appear here.</div>'}</div>

  <div class="section-title"><h3>Driver fleet controls</h3><div class="admin-search-wrap"><input id="admin-driver-search" type="search" value="${esc(adminDriverQuery)}" placeholder="Search driver name, ID, plate…"></div></div>
  <div class="table-wrap"><table class="data-table"><thead><tr><th>Driver</th><th>Vehicle</th><th>Rating</th><th>Trips</th><th>Reports</th><th>Status</th><th>Control</th></tr></thead><tbody id="admin-driver-tbody">${adminDriverRowsHtml()}</tbody></table></div>

  <div class="section-title"><h3>Recent bookings</h3></div>${rideRows(state.rides.slice(-5))}`;
}
function render(){updateUserBar();const pages={home:homePage,book:bookingPage,history:historyPage,profile:profilePage,driver:driverPage,admin:adminPage,login:()=>authPage('login'),register:()=>authPage('register')};app.innerHTML=(pages[page]||homePage)();if(page==='book')setTimeout(initializeMap,50);const active=page==='home'&&activeRideForUser();if(active)setTimeout(()=>initializeActiveRideMap(active),60);else{if(activeRideTimer){clearInterval(activeRideTimer);activeRideTimer=null;}if(countdownInterval){clearInterval(countdownInterval);countdownInterval=null;}if(activeRideMap){activeRideMap.remove();activeRideMap=null;activeRideMarker=null;}}}
function showModal(html,variant=''){document.querySelector('#modal-root').innerHTML=`<div class="modal-backdrop ${variant}" data-action="dismiss-modal"><section class="modal">${html}</section></div>`;}
function closeModal(){stopOfferVoice();document.querySelector('#modal-root').innerHTML='';offerSearch=null;}
function showOffer(index){
  if(!offerSearch)return;
  if(index>=offerSearch.drivers.length){closeModal();notify('No more nearby driver offers.');return;}
  offerSearch.index=index;
  const d=offerSearch.drivers[index],fare=fareFor(d.vehicle,offerSearch.km,d.offerAdjustment),eta=etaForDistance(d.pickupDistance*1.3);
  const diff=Math.round(fare-offerSearch.suggested);
  const fareTag=diff<0?`${money(Math.abs(diff))} below estimate`:diff>0?`${money(diff)} above estimate`:'Matches estimate';
  showModal(`<div class="modal-head"><div><div class="eyebrow">DRIVER OFFER ${index+1} OF ${offerSearch.drivers.length}</div><h2>Nearby driver offer</h2></div><div class="modal-head-tools"><button class="modal-close" data-action="close-modal" aria-label="Close">×</button></div></div>
  <p class="panel-subtitle">${esc(offerSearch.from)} → ${esc(offerSearch.to)} · ${offerSearch.km.toFixed(1)} km trip</p>
  <div id="offer-voice-bar" class="offer-voice-bar ${voiceEnabled?'':'is-muted'}">
    <div class="offer-voice-status"><span class="voice-bars" aria-hidden="true"><i></i><i></i><i></i></span><span id="offer-voice-text">${voiceEnabled?'Announcing price, distance, rating & ETA…':'Voice announcements muted'}</span></div>
    <button class="voice-replay-btn" type="button" data-action="replay-offer-voice">🔊 Replay</button>
  </div>
  <article class="request-card offer-single">
    <div class="request-card-top">
      <div class="driver-info"><strong>${esc(d.name)} <span style="color:#b18b34">★ ${d.rating.toFixed(1)}</span></strong><small>${esc(d.vehicle)} · ${esc(d.plate)}</small></div>
      <span class="driver-avatar">${d.vehicle==='Bike'?'🏍':d.vehicle==='Car'?'🚘':'🛺'}</span>
    </div>
    <div class="offer-price-row">
      <div class="offer-price">${money(fare)}<small>driver fare offer</small></div>
      <span class="offer-fare-tag ${diff>0?'is-higher':''}">${fareTag}</span>
    </div>
    <div class="offer-metrics">
      <div class="offer-metric"><small>Distance</small><strong>${d.pickupDistance.toFixed(1)} km</strong></div>
      <div class="offer-metric"><small>Rating</small><strong>★ ${d.rating.toFixed(1)} / 5</strong></div>
      <div class="offer-metric"><small>Approx. time</small><strong>~${eta} min</strong></div>
    </div>
  </article>
  <div class="offer-map-note">The map shows this driver's location and approach route to your pickup.</div>
  <div class="modal-actions">
    <button class="button button-outline" data-action="${index+1<offerSearch.drivers.length?'next-offer':'decline-all'}">${index+1<offerSearch.drivers.length?'Next offer →':'Decline ride'}</button>
    <button class="button" data-action="confirm-ride" data-driver-id="${d.id}" data-from="${esc(offerSearch.from)}" data-to="${esc(offerSearch.to)}" data-distance="${offerSearch.km}" data-fare="${fare}">Confirm ride</button>
  </div>`,'offer-overlay');
  showDriverRoute(d.id);
  speakOfferText(buildOfferSpeech(d,fare,eta));
}
const locationCoords={
 'University of Peshawar':[34.0151,71.4878],'Islamia College Peshawar':[34.0058,71.4753],'University Town':[33.9990,71.4870],
 'Hayatabad Phase 1':[33.9898,71.4375],'Hayatabad Phase 3':[33.9948,71.4437],'Hayatabad Phase 5':[33.9980,71.4496],'Hayatabad Phase 7':[34.0015,71.4560],
 'Saddar Bazaar':[34.0047,71.5595],'Peshawar Cantonment':[34.0025,71.5580],'Peshawar Railway Station':[34.0013,71.5591],
 'Peshawar Bus Terminal':[33.9780,71.5250],'Qissa Khwani Bazaar':[34.0042,71.5741],'Chowk Yadgar':[34.0052,71.5715],
 'Gulbahar':[34.0245,71.5700],'Tehkal Bala':[34.0084,71.4810],'Tehkal Payan':[34.0110,71.4910],'Board Bazaar':[34.0150,71.4800],
 'Warsak Road':[34.0300,71.5650],'Ring Road Peshawar':[34.0000,71.5300],'Karkhano Market':[33.9713,71.4338],
 'Bacha Khan International Airport':[33.9939,71.5146],'Lady Reading Hospital':[34.0072,71.5743],'Khyber Teaching Hospital':[34.0164,71.4865],
 'Hayatabad Medical Complex':[33.9970,71.4377],'Deans Trade Center':[34.0025,71.5592],'Peshawar Museum':[34.0022,71.5624],
 'Namak Mandi':[34.0052,71.5760],'Hashtnagri':[34.0150,71.5740],'Charsadda Road':[34.0300,71.5850],'Kohat Road':[33.9700,71.5650]
};
function coordsFor(name){return locationCoords[name]||[34.006+Math.random()*.018,71.50+Math.random()*.04];}
function fareFor(vehicle,km,adjustment=0){return Math.max(100,Math.round(km*(vehicle==='Bike'?34:vehicle==='Car'?58:42)+(vehicle==='Bike'?20:vehicle==='Rickshaw'?25:35)+adjustment));}
function driverIcon(driver){return L.divIcon({className:'driver-map-icon',html:`<span>${driver.vehicle==='Bike'?'🏍':driver.vehicle==='Car'?'🚘':'🛺'}</span>`,iconSize:[34,34],iconAnchor:[17,17]});}
function pickupIcon(){return L.divIcon({className:'pickup-map-icon',html:'<span></span>',iconSize:[28,28],iconAnchor:[14,14]});}
function clearMapLayers(){if(!rideMap)return;driverMarkers.forEach(x=>rideMap.removeLayer(x));driverMarkers=[];searchCircles.forEach(x=>rideMap.removeLayer(x));searchCircles=[];if(activeRoute){rideMap.removeLayer(activeRoute);activeRoute=null;}if(tripRoute){rideMap.removeLayer(tripRoute);tripRoute=null;}}
function setPickupPoint(point,label,live=false){pickupPoint=point;livePickup=live;const field=document.querySelector('#pickup');if(field)field.value=label;if(!rideMap)return;if(pickupMarker)pickupMarker.setLatLng(point);else pickupMarker=L.marker(point,{draggable:true,icon:pickupIcon()}).addTo(rideMap);updateDistanceFromMap();pickupMarker.bindTooltip(live?'Your live pickup':'Pickup · drag to adjust');pickupMarker.off('dragend').on('dragend',e=>{pickupPoint=[e.target.getLatLng().lat,e.target.getLatLng().lng];livePickup=true;const f=document.querySelector('#pickup');if(f)f.value='Pinned pickup in Peshawar';});}
function setDestinationPoint(point,label){destinationPoint=point;const field=document.querySelector('#dropoff');if(field)field.value=label;if(!rideMap)return;if(destinationMarker)destinationMarker.setLatLng(point);else destinationMarker=L.circleMarker(point,{radius:7,color:'#fff',weight:3,fillColor:'#173c30',fillOpacity:1}).addTo(rideMap);updateDistanceFromMap();destinationMarker.bindTooltip('Drop-off · '+label);}
function haversine(a,b){const rad=n=>n*Math.PI/180,R=6371,dLat=rad(b[0]-a[0]),dLng=rad(b[1]-a[1]),x=Math.sin(dLat/2)**2+Math.cos(rad(a[0]))*Math.cos(rad(b[0]))*Math.sin(dLng/2)**2;return 2*R*Math.asin(Math.sqrt(x));}
async function roadRoute(a,b){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6500);try{const coords=`${a[1]},${a[0]};${b[1]},${b[0]}`,url=`https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson`;const response=await fetch(url,{signal:controller.signal});if(!response.ok)throw new Error('Routing unavailable');const result=await response.json(),route=result.routes?.[0];if(!route)throw new Error('No road route');return{points:route.geometry.coordinates.map(([lng,lat])=>[lat,lng]),distanceKm:route.distance/1000,durationMin:route.duration/60};}catch(_){return null;}finally{clearTimeout(timer);}}
async function routeTrip(a=pickupPoint,b=destinationPoint){if(!a||!b)return null;const token=++tripRouteToken,route=await roadRoute(a,b);if(token!==tripRouteToken)return null;if(route){tripRouteInfo=route;const input=document.querySelector('#distance');if(input){input.value=route.distanceKm.toFixed(1);updateFare();}if(rideMap&&tripRoute)tripRoute.setLatLngs(route.points);const help=document.querySelector('#distance-help');if(help)help.textContent=`${route.distanceKm.toFixed(1)} km via roads · approx. ${Math.ceil(route.durationMin)} min`;return route;}tripRouteInfo={points:[a,b],distanceKm:haversine(a,b)*1.35,durationMin:haversine(a,b)*1.35/22*60};const input=document.querySelector('#distance');if(input){input.value=Math.max(1,tripRouteInfo.distanceKm).toFixed(1);updateFare();}const help=document.querySelector('#distance-help');if(help)help.textContent='Approximate road distance · routing service unavailable';if(rideMap&&tripRoute)tripRoute.setLatLngs([a,b]);return tripRouteInfo;}
function updateDistanceFromMap(){if(!pickupPoint||!destinationPoint)return;const input=document.querySelector('#distance');if(!input)return;input.value=Math.max(1,haversine(pickupPoint,destinationPoint)*1.35).toFixed(1);updateFare();const help=document.querySelector('#distance-help');if(help)help.textContent='Calculating road route…';clearTimeout(updateDistanceFromMap.timer);updateDistanceFromMap.timer=setTimeout(()=>routeTrip(pickupPoint,destinationPoint),400);}
function drawSearchDrivers(drivers){if(!rideMap||!pickupPoint)return;clearMapLayers();[1000,3000,5000,7000,10000].forEach((r,i)=>searchCircles.push(L.circle(pickupPoint,{radius:r,color:'#18835f',weight:1,opacity:.35,fillColor:'#31aa7c',fillOpacity:.035,className:'search-ring'}).addTo(rideMap)));drivers.forEach(d=>{const m=L.marker([d.lat,d.lng],{icon:driverIcon(d)}).addTo(rideMap);m.bindTooltip(`${d.name} · ${money(fareFor(d.vehicle,Number(document.querySelector('#distance')?.value||1),d.offerAdjustment))}`);driverMarkers.push(m);});}
function showDriverRoute(id){if(!rideMap||!pickupPoint)return;const d=state.drivers.find(x=>x.id===Number(id));if(!d)return;const token=++driverRouteToken;clearMapLayers();const start=[d.lat,d.lng],end=pickupPoint,drop=destinationPoint||coordsFor('Saddar Bazaar'),straightKm=haversine(start,end),approxEta=etaForDistance(straightKm*1.3);selectedDriverEta=approxEta;activeRoute=L.polyline([start,end],{color:'#14805e',weight:5,opacity:.9,dashArray:'8 8'}).addTo(rideMap);tripRoute=L.polyline(tripRouteInfo?.points||[end,drop],{color:'#e0a42c',weight:4,opacity:.85}).addTo(rideMap);L.circle(end,{radius:650,color:'#14805e',weight:1,opacity:.35,fillOpacity:.04}).addTo(rideMap);const marker=L.marker(start,{icon:driverIcon(d)}).addTo(rideMap).bindTooltip(`${d.name} · ${straightKm.toFixed(1)} km away`);driverMarkers.push(marker);const bounds=L.latLngBounds([start,end,drop]);rideMap.fitBounds(bounds,{padding:[60,60],maxZoom:15});const status=document.querySelector('#map-status'),showEta=(eta,source)=>{selectedDriverEta=eta;if(status)status.innerHTML=`<span class="status-dot"></span><strong>${esc(d.name)}</strong> is about <b>${eta} min</b> away <small>· ${source}</small>`;};showEta(approxEta,'approximate');roadRoute(start,end).then(route=>{if(!route||token!==driverRouteToken||!rideMap)return;activeRoute?.setLatLngs(route.points);showEta(etaForDistance(route.distanceKm),'distance estimate');});}
function updateActiveTimer(ride){
  const timer=document.querySelector('#active-countdown');
  if(!timer)return;
  if(ride.status==='Arrived'){timer.textContent='Waiting';return;}
  if(ride.status==='In Progress'){
    const remaining=Math.max(0,Math.ceil((new Date(ride.tripEndsAt).getTime()-Date.now())/1000));
    timer.textContent=remaining?`${String(Math.floor(remaining/60)).padStart(2,'0')}:${String(remaining%60).padStart(2,'0')}`:'Arrived';
    if(remaining===0&&!document.querySelector('[data-action="complete-ride"]'))render();
    return;
  }
  const remaining=Math.max(0,Math.ceil((new Date(ride.arrivalAt).getTime()-Date.now())/1000));
  timer.textContent=remaining?`${String(Math.floor(remaining/60)).padStart(2,'0')}:${String(remaining%60).padStart(2,'0')}`:'Waiting';
  if(remaining===0&&arrivedSyncId!==ride.id){
    const u=user();
    if(!u)return;
    arrivedSyncId=ride.id;
    api('ride/arrived',{userId:u.id,rideId:ride.id}).then(async()=>{await refreshData();render();notify('Your driver has arrived and is waiting at pickup!');}).catch(()=>{arrivedSyncId=null;});
  }
}
function pointAlong(points,progress){if(points.length<2)return points[0];const p=Math.max(0,Math.min(1,progress))*(points.length-1),i=Math.floor(p),f=p-i,a=points[i],b=points[Math.min(i+1,points.length-1)];return[a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f];}
function initializeActiveRideMap(ride){
  const el=document.querySelector('#active-ride-map');
  if(!el||!window.L)return;
  if(activeRideTimer){clearInterval(activeRideTimer);activeRideTimer=null;}
  if(countdownInterval){clearInterval(countdownInterval);countdownInterval=null;}
  if(activeRideMap){activeRideMap.remove();activeRideMap=null;}
  const d=state.drivers.find(x=>x.id===ride.driverId);
  if(!d)return;
  const start=[d.lat,d.lng],pickup=[Number(ride.pickupLat),Number(ride.pickupLng)],drop=[Number(ride.dropoffLat),Number(ride.dropoffLng)];
  activeRideMap=L.map(el,{zoomControl:true}).setView(pickup,13);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'}).addTo(activeRideMap);
  L.marker(pickup,{icon:pickupIcon()}).addTo(activeRideMap).bindTooltip('Your pickup');
  L.circleMarker(drop,{radius:7,color:'#fff',weight:3,fillColor:'#e0a42c',fillOpacity:1}).addTo(activeRideMap).bindTooltip('Drop-off · '+ride.dropoff);
  const isApproaching=ride.status==='Active';
  const approach=isApproaching?L.polyline([start,pickup],{color:'#14805e',weight:5,dashArray:'8 8'}).addTo(activeRideMap):null;
  const tripLine=L.polyline([pickup,drop],{color:ride.status==='In Progress'?'#14805e':'#e0a42c',weight:ride.status==='In Progress'?5:4}).addTo(activeRideMap);
  const initialPos=isApproaching?start:pickup;
  const initialTip=isApproaching?`${d.name} · heading to pickup`:ride.status==='Arrived'?`${d.name} · waiting at pickup`:`${d.name} · heading to ${ride.dropoff}`;
  activeRideMarker=L.marker(initialPos,{icon:driverIcon(d)}).addTo(activeRideMap).bindTooltip(initialTip);
  activeRideMap.fitBounds(isApproaching?[start,pickup,drop]:[pickup,drop],{padding:[45,45],maxZoom:15});
  let approachPoints=[start,pickup],tripPoints=[pickup,drop];
  if(isApproaching)roadRoute(start,pickup).then(route=>{if(!route||!activeRideMap)return;approachPoints=route.points;approach?.setLatLngs(approachPoints);});
  roadRoute(pickup,drop).then(route=>{if(!route||!activeRideMap)return;tripPoints=route.points;tripLine.setLatLngs(tripPoints);});
  const arrivalMs=new Date(ride.arrivalAt).getTime(),approachTotalMs=Math.max(120000,Number(ride.etaMinutes||8)*60000);
  const tripStartMs=ride.tripStartedAt?new Date(ride.tripStartedAt).getTime():Date.now(),tripEndMs=ride.tripEndsAt?new Date(ride.tripEndsAt).getTime():Date.now();
  const tripTotalMs=Math.max(1000,tripEndMs-tripStartMs);
  const move=()=>{
    if(!activeRideMap||!activeRideMarker)return;
    if(ride.status==='Active'){
      const progress=Math.max(0,Math.min(1,1-(arrivalMs-Date.now())/approachTotalMs));
      activeRideMarker.setLatLng(pointAlong(approachPoints,progress));
    }else if(ride.status==='Arrived'){
      activeRideMarker.setLatLng(pickup);
    }else if(ride.status==='In Progress'){
      const progress=Math.max(0,Math.min(1,(Date.now()-tripStartMs)/tripTotalMs));
      activeRideMarker.setLatLng(pointAlong(tripPoints,progress));
    }
    updateActiveTimer(ride);
  };
  move();
  activeRideTimer=setInterval(move,500);
  setTimeout(()=>activeRideMap&&activeRideMap.invalidateSize(),100);
}
function locateCurrentPickup(){if(!navigator.geolocation){notify('This browser does not support location access.');return;}notify('Getting your current location…');navigator.geolocation.getCurrentPosition(pos=>{const p=[pos.coords.latitude,pos.coords.longitude];if(p[0]<33.85||p[0]>34.15||p[1]<71.35||p[1]>71.70){notify('Your current location is outside the Peshawar service area.');return;}setPickupPoint(p,'My current location',true);if(rideMap)rideMap.setView(p,15);notify('Live pickup location added.');},()=>notify('Location access was unavailable. Click the map to pin pickup.'),{enableHighAccuracy:true,timeout:10000});}
function initializeMap(){const el=document.querySelector('#ride-map');if(!el)return;if(!window.L){const status=document.querySelector('#map-status');if(status)status.textContent='Map library could not load. Check your internet connection.';return;}if(routeTimer){clearInterval(routeTimer);routeTimer=null;}if(rideMap){rideMap.remove();rideMap=null;}pickupMarker=null;destinationMarker=null;driverMarkers=[];searchCircles=[];activeRoute=null;tripRoute=null;rideMap=L.map(el,{zoomControl:true}).setView([34.008,71.525],13);L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'}).addTo(rideMap);setTimeout(()=>rideMap&&rideMap.invalidateSize(),100);rideMap.on('click',e=>{const p=[e.latlng.lat,e.latlng.lng];if(p[0]<33.85||p[0]>34.15||p[1]<71.35||p[1]>71.70){notify('Place the pickup pin inside Peshawar.');return;}setPickupPoint(p,'Pinned pickup in Peshawar',true);});const from=document.querySelector('#pickup'),to=document.querySelector('#dropoff');const startName=state.locations.includes(from?.value)?from.value:'University Town',endName=state.locations.includes(to?.value)?to.value:'Saddar Bazaar';const useLive=livePickup&&pickupPoint;setPickupPoint(useLive?pickupPoint:coordsFor(startName),useLive?'My current location':startName,Boolean(useLive));setDestinationPoint(coordsFor(endName),endName);from?.addEventListener('change',()=>{if(from.value==='Use my current location'||from.value==='My current location'){locateCurrentPickup();return;}if(!state.locations.includes(from.value)){notify('Choose a Peshawar location or use the map pin.');return;}const p=coordsFor(from.value);setPickupPoint(p,from.value);rideMap.panTo(p);});to?.addEventListener('change',()=>{if(!state.locations.includes(to.value)){notify('Choose a Peshawar drop-off location.');return;}const p=coordsFor(to.value);setDestinationPoint(p,to.value);rideMap.fitBounds([pickupPoint,p],{padding:[45,45]});});document.querySelector('#locate-me')?.addEventListener('click',locateCurrentPickup);const drivers=state.drivers.filter(d=>d.available);drivers.forEach(d=>{const m=L.marker([d.lat,d.lng],{icon:driverIcon(d)}).addTo(rideMap);m.bindTooltip(`${d.name} · ${d.vehicle}`);driverMarkers.push(m);});}
function updatePickupDestination(){const from=document.querySelector('#pickup')?.value.trim(),to=document.querySelector('#dropoff')?.value.trim();if(from&&state.locations.includes(from))setPickupPoint(coordsFor(from),from);if(to&&state.locations.includes(to))setDestinationPoint(coordsFor(to),to);}

function updateFare(){const input=document.querySelector('#distance');if(!input)return;const km=Math.max(1,Number(input.value)||1);document.querySelector('#distance-label').textContent=km+' km';document.querySelector('#suggested-fare').textContent=money(fareFor(selectedVehicle,km));}
async function findDrivers(){
 if(activeRideForUser()){setPage('home');notify('Cancel your active ride before booking another.');return;}
 if(!user()){setPage('login');notify('Sign in to book a ride.');return;}
 const from=document.querySelector('#pickup').value.trim(),to=document.querySelector('#dropoff').value.trim();
 const initialKm=Number(document.querySelector('#distance').value),offer=Number(document.querySelector('#offer').value)||0;
 if((!state.locations.includes(from)&&!livePickup)||!state.locations.includes(to)||(from===to&&!livePickup)||!initialKm||initialKm<1||initialKm>200){notify('Choose two different Peshawar locations from the suggestions and enter a valid route.');return;}
 clearTimeout(updateDistanceFromMap.timer);await routeTrip(pickupPoint,destinationPoint);
 const km=Number(document.querySelector('#distance').value)||initialKm;
 const matches=state.drivers.filter(d=>d.available&&d.vehicle===selectedVehicle&&d.maxDistance>=km&&haversine([d.lat,d.lng],pickupPoint)<=15)
   .map(d=>({...d,pickupDistance:haversine([d.lat,d.lng],pickupPoint)})).sort((a,b)=>a.pickupDistance-b.pickupDistance).slice(0,50);
 if(!matches.length){notify('No online drivers match this vehicle and distance.');return;}
 drawSearchDrivers(matches);const status=document.querySelector('#map-status');
 if(status)status.innerHTML='<span class="status-pulse"></span>Searching up to 50 nearby drivers…';
 await new Promise(resolve=>setTimeout(resolve,4500));
 const actualKm=Number(document.querySelector('#distance').value)||km;
 const suggested=fareFor(selectedVehicle,actualKm);
 offerSearch={drivers:matches,from,to,km:actualKm,suggested,offer,index:0};
 showOffer(0);
} 

document.querySelector('.sidebar').addEventListener('click',e=>{const b=e.target.closest('[data-page]');if(b){e.preventDefault();if(['history','profile','book'].includes(b.dataset.page)&&!user()){setPage('login');notify('Sign in to continue.');return;}if(b.dataset.page==='book'&&activeRideForUser()){setPage('home');notify('Cancel or complete your active ride before booking another.');return;}if(b.dataset.page==='home'&&!user())session.role='passenger';setPage(b.dataset.page);}});
document.addEventListener('input',e=>{
 if(e.target.id==='distance')updateFare();
 if(e.target.id==='admin-driver-search'){adminDriverQuery=e.target.value;const tbody=document.querySelector('#admin-driver-tbody');if(tbody)tbody.innerHTML=adminDriverRowsHtml();}
});
document.addEventListener('submit',async e=>{e.preventDefault();const form=e.target,formId=form.getAttribute('id'),data=Object.fromEntries(new FormData(form));try{
 if(formId==='auth-form'){
  let result;
  if(page==='register') result=await api('register',data);
  else result=await api('login/passenger',data);
  if(result.admin){
   session={role:'admin',userId:null,driverId:null,adminId:result.admin.id,adminToken:result.adminToken,adminName:result.admin.name,adminEmail:result.admin.email};
   await refreshData();setPage('admin');notify(`Signed in as admin (${result.admin.email}).`);return;
  }
  session={role:'passenger',userId:result.user.id,driverId:null,adminId:null,adminToken:null,adminName:null,adminEmail:null};await refreshData();setPage('home');notify(page==='register'?'Welcome to SmartRide.':'Signed in successfully.');
 }
 if(formId==='driver-form'){
  const result=await api('login/driver',{id:data.id,password:data.password});session={role:'driver',driverId:result.driver.id,userId:null,adminId:null,adminToken:null,adminName:null,adminEmail:null};await refreshData();setPage('driver');notify('Signed in to driver portal.');
 }
 if(formId==='admin-form'){
  const result=await api('login/admin',{email:data.email,password:data.password});
  session={role:'admin',driverId:null,userId:null,adminId:result.admin.id,adminToken:result.adminToken,adminName:result.admin.name,adminEmail:result.admin.email};
  await refreshData();setPage('admin');notify('Admin controls unlocked.');
 }
 if(formId==='report-driver-form'){
  const u=user();if(!u)return;
  await api('report/driver',{userId:u.id,driverId:Number(data.driverId),category:data.category,details:data.details});
  await refreshData();closeModal();render();notify('Report submitted to admin for review.');
 }
 }catch(error){const target=document.querySelector(formId==='auth-form'?'#auth-error':formId==='driver-form'?'#driver-error':formId==='admin-form'?'#admin-error':'#report-error');if(target)target.textContent=error.message;else notify(error.message);}
});
document.addEventListener('click',e=>{const btn=e.target.closest('[data-action]'),action=btn?.dataset.action;if(e.target.matches('.modal-backdrop')){closeModal();return;}if(!action)return;
 if(action==='book'){if(!user()){setPage('login');notify('Sign in to book your ride.');}else if(activeRideForUser())notify('Cancel or complete your active ride before booking another.');else setPage('book');}
 if(action==='history')setPage(user()?'history':'login');
 if(action==='quick-book'){if(activeRideForUser()){notify('Cancel or complete your active ride before booking another.');return;}if(!user()){setPage('login');notify('Sign in to book your ride.');return;}const a=document.querySelector('#quick-pickup').value,b=document.querySelector('#quick-dropoff').value;setPage('book');if(a==='Use my current location'){setTimeout(locateCurrentPickup,180);}else if(a&&state.locations.includes(a)){pickupPoint=coordsFor(a);livePickup=false;setTimeout(()=>{const f=document.querySelector('#pickup');if(f)f.value=a;},80);}if(b){destinationPoint=coordsFor(b);setTimeout(()=>{const f=document.querySelector('#dropoff');if(f)f.value=b;},80);}}
 if(action==='find-drivers'){primeVoice();findDrivers();}
 if(action==='next-offer'){primeVoice();if(offerSearch)showOffer(offerSearch.index+1);}
 if(action==='replay-offer-voice'){if(!('speechSynthesis' in window)){notify('Voice playback is not supported in this browser.');return;}voiceEnabled=true;localStorage.setItem('smartride_voice','true');primeVoice();if(lastOfferSpeech)speakOfferText(lastOfferSpeech);else notify('No offer announcement to replay yet.');}
 if(action==='decline-all'){closeModal();notify('You declined the available ride offers.');}
 if(action==='confirm-ride'){const id=Number(btn.dataset.driverId||0),u=user();if(!u)return;const km=Number(btn.dataset.distance);api('book',{userId:u.id,driverId:id,pickup:btn.dataset.from,dropoff:btn.dataset.to,distance:km,vehicle:state.drivers.find(d=>d.id===id)?.vehicle,fare:Number(btn.dataset.fare),etaMinutes:selectedDriverEta,tripMinutes:etaForDistance(km),pickupLat:pickupPoint[0],pickupLng:pickupPoint[1],dropoffLat:destinationPoint[0],dropoffLng:destinationPoint[1]}).then(async()=>{arrivedSyncId=null;await refreshData();closeModal();setPage('home');notify('Ride confirmed. Your countdown and approaching driver are on the map.');}).catch(err=>notify(err.message));}
 if(action==='close-modal'||action==='dismiss-modal')closeModal();
 if(action==='switch-auth')setPage(page==='register'?'login':'register');
 if(action==='logout'){session={role:'passenger',userId:null,driverId:null,adminId:null,adminToken:null,adminName:null,adminEmail:null};setPage('home');notify('You have signed out.');}
 if(action==='cancel-active-ride'){const u=user();if(!u)return;api('ride/cancel',{userId:u.id,rideId:Number(btn.dataset.rideId)}).then(async()=>{arrivedSyncId=null;await refreshData();setPage('home');notify('Active ride canceled. You can book another ride now.');}).catch(err=>notify(err.message));}
 if(action==='fast-forward-arrival'){const u=user();if(!u)return;api('ride/fast-forward',{userId:u.id,rideId:Number(btn.dataset.rideId)}).then(async res=>{await refreshData();render();notify(res.ride?.status==='Arrived'?'Demo driver arrived and is waiting at pickup.':'Demo trip fast-forwarded to destination.');}).catch(err=>notify(err.message));}
 if(action==='start-ride'){const u=user();if(!u)return;api('ride/start',{userId:u.id,rideId:Number(btn.dataset.rideId)}).then(async()=>{await refreshData();render();notify('You are in the car! Heading toward your destination.');}).catch(err=>notify(err.message));}
 if(action==='complete-ride'){const u=user();if(!u)return;api('ride/complete',{userId:u.id,rideId:Number(btn.dataset.rideId)}).then(async()=>{arrivedSyncId=null;await refreshData();render();notify('Ride completed! You can book another ride anytime.');}).catch(err=>notify(err.message));}
 if(action==='open-report-driver'){
  const u=user();if(!u){setPage('login');notify('Sign in to report a driver.');return;}
  const d=state.drivers.find(x=>x.id===Number(btn.dataset.driverId));if(!d)return;
  showModal(`<div class="modal-head"><div><div class="eyebrow">SAFETY &amp; QUALITY</div><h2>Report ${esc(d.name)}</h2></div><button class="modal-close" data-action="close-modal">×</button></div>
  <p class="panel-subtitle">Driver D-${d.id} · ${esc(d.vehicle)} (${esc(d.plate)}). Reports are reviewed by the admin.</p>
  <form id="report-driver-form" class="booking-form">
    <input type="hidden" name="driverId" value="${d.id}">
    <div class="field"><label>Issue category</label><select name="category" required><option value="Overcharging">Overcharging</option><option value="Late arrival">Late arrival</option><option value="Reckless driving">Reckless driving</option><option value="Rude behavior">Rude behavior</option><option value="Vehicle condition">Vehicle condition</option><option value="Other">Other</option></select></div>
    <div class="field"><label>Details</label><textarea name="details" rows="3" required minlength="5" placeholder="Describe what happened during the ride…"></textarea></div>
    <p class="form-error" id="report-error"></p>
    <div class="modal-actions"><button type="button" class="button button-outline" data-action="close-modal">Cancel</button><button class="button">Submit report</button></div>
  </form>`);
 }
 if(action==='admin-delete-user'){
  const uid=Number(btn.dataset.userId),uname=btn.dataset.userName||'this user',rcount=Number(btn.dataset.rideCount||0);
  showModal(`<div class="modal-head"><div><div class="eyebrow">ADMIN CONFIRMATION</div><h2>Delete passenger account</h2></div><button class="modal-close" data-action="close-modal">×</button></div>
  <p class="panel-subtitle">Are you sure you want to permanently delete <strong>${esc(uname)}</strong> (U-${uid}) from SQLite? This will also remove their ${rcount} ${rcount===1?'ride':'rides'}.</p>
  <div class="modal-actions"><button type="button" class="button button-outline" data-action="close-modal">Cancel</button><button type="button" class="button btn-danger" data-action="confirm-delete-user" data-user-id="${uid}">Delete user</button></div>`);
 }
 if(action==='confirm-delete-user'){
  api('admin/user/delete',{adminId:session.adminId,adminToken:session.adminToken,userId:Number(btn.dataset.userId)}).then(async()=>{await refreshData();closeModal();render();notify('User deleted from SQLite database.');}).catch(err=>notify(err.message));
 }
 if(action==='admin-report-filter'){adminReportFilter=btn.dataset.filter||'All';render();}
 if(action==='admin-report-status'){
  const status=btn.dataset.status,note=status==='Resolved'?'Resolved by admin':status==='Reviewed'?'Reviewed by admin':'';
  api('admin/report/action',{adminId:session.adminId,adminToken:session.adminToken,reportId:Number(btn.dataset.reportId),status,adminNote:note}).then(async()=>{await refreshData();render();notify(`Report marked as ${status}.`);}).catch(err=>notify(err.message));
 }
 if(action==='admin-toggle-driver'){
  api('admin/driver/toggle',{adminId:session.adminId,adminToken:session.adminToken,driverId:Number(btn.dataset.driverId),available:btn.dataset.next==='1'}).then(async res=>{await refreshData();render();notify(`${res.driver.name} is now ${res.driver.available?'Online':'Offline'}.`);}).catch(err=>notify(err.message));
 }
 if(action==='accept-request'||action==='decline-request'){const d=driver();if(!d)return;api('driver/request/action',{driverId:d.id,requestId:Number(e.target.closest('[data-request-id]').dataset.requestId),action:action==='accept-request'?'Accept':'Decline'}).then(async()=>{await refreshData();render();notify(action==='accept-request'?'Ride request accepted.':'Ride request declined.');}).catch(err=>notify(err.message));}
 if(action==='toggle-driver'){const d=driver();if(d){api('driver/availability',{driverId:d.id,available:!d.available}).then(async()=>{await refreshData();render();notify(driver().available?'You are now online.':'You are now offline.');}).catch(err=>notify(err.message));}}
 });
document.addEventListener('click',e=>{const b=e.target.closest('[data-vehicle]');if(b){selectedVehicle=b.dataset.vehicle;document.querySelectorAll('[data-vehicle]').forEach(x=>x.classList.toggle('active',x===b));updateFare();}});
document.querySelector('#voice-toggle')?.addEventListener('click',()=>{
  voiceEnabled=!voiceEnabled;
  localStorage.setItem('smartride_voice',String(voiceEnabled));
  if(!voiceEnabled){stopOfferVoice();notify('Offer voice announcements muted.');}
  else{
    primeVoice();
    updateVoiceUi(false);
    if(offerSearch&&lastOfferSpeech)speakOfferText(lastOfferSpeech);
    else notify('Offer voice announcements enabled.');
  }
});
document.querySelector('#account-menu').addEventListener('click',()=>{if(user())setPage('profile');else if(driver())setPage('driver');else if(session.role==='admin')setPage('admin');else setPage('login');});
document.querySelector('#topbar-avatar')?.addEventListener('click',()=>{if(user())setPage('profile');else if(driver())setPage('driver');else if(session.role==='admin')setPage('admin');else setPage('login');});
refreshData().then(()=>{render();}).catch(error=>{render();notify('Backend unavailable. Start the app with: python3 server.py');});
setInterval(()=>{const active=activeRideForUser();if(active&&page==='home')updateActiveTimer(active);},1000);
