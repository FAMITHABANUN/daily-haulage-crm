/* =========================================================
   RATES MODULE (Billing desk): rate calculator, rate card,
   standard charges, customer rate sheets and the partner
   rental rate card. Requires billing.js (BILL.u).

   Privacy: the vehicle owner's rate and margin exist only on
   billing-desk screens and in staff-only tables. Nothing here
   prints them.
   ========================================================= */

const RT = (() => {
  const U = BILL.u;
  const { co, r2, money, dmy, printDoc, header, freightLabel } = U;
  const UNITS = ['per trip', 'per hour', 'per tonne', 'per drop', 'per day', 'per month', 'fixed'];
  const SHEET_SERVICES = ['Container transport', 'Tipper transport', 'Dedicated vehicle', 'Transport coordination'];
  const SHEET_UNITS = ['Per trip', 'Per tonne', 'Per hour', 'Per month'];
  const NEEDS_QUOTE = r => ['Submitted', 'Under Review'].includes(r.st) || /Reject/i.test(r.st);

  let CALC = null;     // calculator inputs
  let RS = null;       // rate sheet being built
  let RENT = { type: 'wo', km: '' };

  const must = ({ error }) => { if (error) throw new Error(error.message); };
  const num = v => (v === '' || v == null) ? null : Number(v);
  const gstOptions = sel => [0, 5, 12, 18].map(g =>
    `<option value="${g}" ${String(g) === String(sel) ? 'selected' : ''}>${g === 0 ? 'No GST' : g + '%'}</option>`).join('');

  const docShell = (title, meta, body) =>
    `<div class="doc">${header()}<h1>${E(title)}</h1><div class="meta">${meta}</div>${body}
     <div class="sig">For <b>${E(co().legal_name)}</b><br><br><br>Authorised signatory</div></div>`;

  const notes = items => `<div class="box"><small>Notes</small><div class="sm">${E(items.join('\n'))}</div></div>`;

  const groups = rows => {
    const out = [];
    rows.forEach(r => {
      const g = r.group || 'Other';
      let x = out.find(y => y.name === g);
      if (!x) { x = { name: g, rows: [] }; out.push(x); }
      x.rows.push(r);
    });
    return out;
  };

  /* =================== RATE CALCULATOR =================== */
  const calcDefaults = () => ({
    from: '', to: '', vt: '', dist: '', trip: '1', rate: '', min: '',
    toll: '', load: '', wh: '', wr: '300', oth: '', gst: String(co().default_gst),
    cost: '', charges: {}, req: ''
  });

  const kcRead = () => {
    const f = document.getElementById('kc');
    if (!f) return CALC;
    const e = f.elements;
    const charges = {};
    (D.charges || []).forEach(c => {
      if (e['sc' + c.id] && e['sc' + c.id].checked) charges[c.id] = Number(e['sq' + c.id].value) || 0;
    });
    CALC = {
      from: e.from.value, to: e.to.value, vt: e.vt.value, dist: e.dist.value, trip: e.trip.value,
      rate: e.rate.value, min: e.min.value, toll: e.toll.value, load: e.load.value, wh: e.wh.value,
      wr: e.wr.value, oth: e.oth.value, gst: e.gst.value, cost: e.cost.value, charges,
      req: e.req ? e.req.value : ''
    };
    return CALC;
  };

  const kcCompute = v => {
    const trip = Number(v.trip) === 2 ? 2 : 1;
    const dist = Number(v.dist) || 0, rate = Number(v.rate) || 0;
    const minKm = (Number(co().min_trip_km) || 50) * trip, km = dist * trip;
    const autoMin = rate * minKm;
    const mn = Number(v.min) || autoMin;
    const fr = km > 0 ? Math.max(km * rate, mn, autoMin) : (mn || 0);
    const extra = (D.charges || []).filter(c => v.charges && v.charges[c.id] != null && Number(c.amount) > 0)
      .map(c => ({ n: c.name, u: c.unit, a: Number(c.amount), q: v.charges[c.id], t: r2(v.charges[c.id] * Number(c.amount)) }));
    const toll = Number(v.toll) || 0, load = Number(v.load) || 0, oth = Number(v.oth) || 0;
    const wt = r2((Number(v.wh) || 0) * (Number(v.wr) || 0));
    const os = r2(extra.reduce((a, x) => a + x.t, 0));
    const sub = r2(fr + toll + load + wt + oth + os);
    const gp = Number(v.gst) || 0, g = r2(sub * gp / 100);
    return { trip, dist, km, minKm, rate, min: mn, fr: r2(fr), toll, load, wt, oth, extra, sub, gp, g,
             tot: r2(sub + g), cost: Number(v.cost) || 0,
             minKmApplied: km > 0 && km < minKm && rate > 0 };
  };

  const kcFreightLabel = (v, c) => {
    const route = v.from || v.to ? `${v.from || '-'} to ${v.to || '-'}` : '';
    let d = 'Freight' + (route ? ': ' + route : '');
    if (c.minKmApplied) d += ` (${c.km} km actual, ${c.minKm} km min trip applied @ ${money(c.rate)}/km)`;
    else if (c.km > 0 && c.rate > 0 && c.km * c.rate < c.min) d += ` (minimum freight ${money(c.min)} applied)`;
    else if (c.km > 0 && c.rate > 0) d += ` (${c.km} km @ ${money(c.rate)}/km${c.trip === 2 ? ', round trip' : ''})`;
    else if (c.fr > 0) d += ` (minimum ${money(c.fr)})`;
    return d;
  };

  const kcResult = c => `
    <table><tr><th>Charge</th><th class="n">Amount</th></tr>
      <tr><td>Freight${c.minKmApplied ? ' <small>(' + c.minKm + ' km minimum trip applied)</small>' : ''}</td><td class="n">${money(c.fr)}</td></tr>
      ${c.toll ? `<tr><td>Tolls</td><td class="n">${money(c.toll)}</td></tr>` : ''}
      ${c.load ? `<tr><td>Loading and unloading</td><td class="n">${money(c.load)}</td></tr>` : ''}
      ${c.wt ? `<tr><td>Waiting charges</td><td class="n">${money(c.wt)}</td></tr>` : ''}
      ${c.oth ? `<tr><td>Other charges</td><td class="n">${money(c.oth)}</td></tr>` : ''}
      ${c.extra.map(x => `<tr><td>${E(x.n)} (${x.q} × ${money(x.a)} ${E(x.u)})</td><td class="n">${money(x.t)}</td></tr>`).join('')}
      <tr><td><b>Subtotal</b></td><td class="n"><b>${money(c.sub)}</b></td></tr>
      ${c.gp ? `<tr><td>GST @ ${c.gp}%</td><td class="n">${money(c.g)}</td></tr>` : ''}
      <tr><td><b>Total</b></td><td class="n"><b>${money(c.tot)}</b></td></tr></table>`;

  const kcMargin = c => c.cost > 0 && c.sub > 0
    ? `Customer subtotal <b>${money(c.sub)}</b> · Owner's rate <b>${money(c.cost)}</b> · Gross margin <b>${money(r2(c.sub - c.cost))}</b> (${(100 * (c.sub - c.cost) / c.sub).toFixed(1)}%) before overheads` +
      (c.sub < c.cost ? '<br><b style="color:var(--r)">Negative margin. Do not accept this trip.</b>' : '')
    : 'Enter the vehicle owner\'s rate to see your gross margin. This is private and is never printed.';

  window.kcUpdate = () => {
    const v = kcRead();
    const c = kcCompute(v);
    const res = document.getElementById('kc-res'), mg = document.getElementById('kc-margin');
    if (res) res.innerHTML = kcResult(c);
    if (mg) mg.innerHTML = kcMargin(c);
  };

  window.kcPick = () => {
    const f = document.getElementById('kc');
    const row = CAT_ROWS.find(x => x.name === f.elements.vt.value);
    if (row) {
      f.elements.rate.value = row.rate || '';
      f.elements.min.value = row.min != null ? row.min : (row.rate ? r2(row.rate * (Number(co().min_trip_km) || 50)) : '');
    }
    window.kcUpdate();
  };

  const calc = () => {
    if (!CALC) CALC = calcDefaults();
    const v = CALC;
    const todo = D.req.filter(NEEDS_QUOTE);
    const km = Number(co().min_trip_km) || 50;
    const n = (name, label, type = 'number', extra = 'min="0" step="any"') =>
      `<label>${label}<input name="${name}" type="${type}" value="${E(v[name])}" ${extra}></label>`;

    return `<div class="c"><form id="kc" oninput="kcUpdate()" onsubmit="return false">
      <small>Policy: the common minimum billable trip for all vehicles is ${km} km.</small>
      <div class="fm" style="margin-top:8px">
        ${n('from', 'From', 'text', '')}${n('to', 'To', 'text', '')}
        <label>Vehicle type<select name="vt" onchange="kcPick()"><option value="">Select vehicle type</option>${catOptions(v.vt)}</select></label>
        ${n('dist', 'Distance (km)', 'number', `min="0" step="any" placeholder="${km} (min trip)"`)}
        <label>Distance charged<select name="trip"><option value="1" ${v.trip !== '2' ? 'selected' : ''}>One way</option>
          <option value="2" ${v.trip === '2' ? 'selected' : ''}>Round trip (both ways)</option></select></label>
        ${n('rate', 'Rate per km (₹)', 'number', 'min="0" step="any" placeholder="Auto from rate card"')}
        ${n('min', `Minimum freight (₹, ${km} km min)`, 'number', 'min="0" step="any" placeholder="Auto-calculated"')}
      </div>
      <h2>Extra charges</h2>
      <div class="fm">
        ${n('toll', 'Tolls (₹)')}${n('load', 'Loading and unloading (₹)')}${n('wh', 'Waiting hours')}
        ${n('wr', 'Waiting rate per hour (₹)')}${n('oth', 'Other charges (₹)')}
        <label>GST rate<select name="gst">${gstOptions(v.gst)}</select></label>
      </div>
      <h2>Other services</h2>
      ${(D.charges || []).filter(c => c.active !== false).map(c => `<div class="row" style="margin:4px 0">
        <label style="flex-direction:row;align-items:center;gap:8px;color:var(--ink)">
          <input type="checkbox" name="sc${c.id}" ${v.charges[c.id] != null ? 'checked' : ''}> ${E(c.name)}
          <small style="display:inline">${Number(c.amount) > 0 ? money(c.amount) + ' ' + E(c.unit) : 'set the amount in Rate card'}</small></label>
        <input name="sq${c.id}" type="number" min="0" step="any" value="${v.charges[c.id] != null ? v.charges[c.id] : 1}" style="width:80px" aria-label="Quantity"></div>`).join('')}
      <div class="c" style="margin:12px 0;border-left:5px solid var(--r)"><b>Your margin (private)</b>
        <small>Staff only. Never printed, never shown to the client.</small>
        <label style="margin-top:6px">Vehicle owner's rate for this trip (₹)<input name="cost" type="number" min="0" step="any" value="${E(v.cost)}" placeholder="Enter partner vehicle owner cost"></label>
        <div id="kc-margin"></div></div>
      <h2>Result</h2><div class="w" id="kc-res"></div>
      <div class="fm" style="margin-top:12px">
        <label>Use in quotation for request<select name="req"><option value="">Choose a request</option>${todo.map(r =>
          `<option value="${r.id}" ${String(v.req) === String(r.id) ? 'selected' : ''}>#${r.id} · ${E(r.client)} · ${E(r.from)} → ${E(r.to)}</option>`).join('')}</select></label>
        <div style="align-self:end">${btn('Use in quotation', 'kcUse', '', 'p')}${btn('Print calculation', 'kcPrint', '')}${btn('Add to rate sheet', 'kcSheet', '')}</div>
      </div></form></div>`;
  };

  H.kcPrint = () => {
    const v = kcRead(), c = kcCompute(v);
    const rows = [[kcFreightLabel(v, c), c.fr]];
    if (c.toll) rows.push(['Tolls', c.toll]);
    if (c.load) rows.push(['Loading and unloading', c.load]);
    if (c.wt) rows.push([`Waiting charges (${v.wh} h)`, c.wt]);
    if (c.oth) rows.push(['Other charges', c.oth]);
    c.extra.forEach(x => rows.push([`${x.n} (${x.q} × ${money(x.a)} ${x.u})`, x.t]));
    const route = v.from || v.to ? `${E(v.from || '-')} to ${E(v.to || '-')}` : '-';
    return printDoc('Rate calculation', docShell('RATE CALCULATION', `<div>Date: ${E(dmy(today()))}</div>`,
      `<div class="box"><small>Route</small><br>${route}<br>Distance: ${c.dist ? E(c.dist) + ' km' + (c.trip === 2 ? ' x 2 (round trip) = ' + c.km + ' km' : '') : '-'}
         <br>Vehicle: ${E(v.vt || '-')}</div>
       <table><tr><th>#</th><th>Charge</th><th class="n">Amount</th></tr>${rows.map((r, i) =>
         `<tr><td>${i + 1}</td><td>${E(r[0])}</td><td class="n">${money(r[1])}</td></tr>`).join('')}</table>
       <table class="tot"><tr><td>Subtotal</td><td class="n">${money(c.sub)}</td></tr>
         ${c.gp ? `<tr><td>GST @ ${c.gp}%</td><td class="n">${money(c.g)}</td></tr>` : ''}
         <tr class="g"><td>Total</td><td class="n">${money(c.tot)}</td></tr></table>
       <div class="w">${E(BILL.inWords(c.tot))}</div>
       ${notes([`Common minimum billable trip distance for all vehicles is ${Number(co().min_trip_km) || 50} km.`])}`));
  };

  H.kcUse = () => {
    const v = kcRead();
    if (!v.req) throw new Error('Choose the request to quote first.');
    const c = kcCompute(v);
    if (!(c.fr > 0)) throw new Error('Choose a vehicle type with a rate, or enter the rate.');
    const r = fr(D.req, v.req);
    const label = kcFreightLabel({ ...v, from: v.from || r.from, to: v.to || r.to }, c);
    const items = [{ d: label, q: 1, r: c.fr }];
    if (c.toll) items.push({ d: 'Tolls', q: 1, r: c.toll });
    if (c.load) items.push({ d: 'Loading and unloading', q: 1, r: c.load });
    if (c.wt) items.push({ d: `Waiting charges (${v.wh} h)`, q: 1, r: c.wt });
    if (c.oth) items.push({ d: 'Other charges', q: 1, r: c.oth });
    c.extra.forEach(x => items.push({ d: `${x.n} (${x.u})`, q: x.q, r: x.a }));
    U.setQuoteBuilder({
      req: r.id, gst: v.gst, valid: String(co().quote_valid_days), terms: co().quote_terms || '', notes: '',
      vt: v.vt || r.cat, dist: v.dist, trip: v.trip, cost: v.cost, items
    });
    location.hash = 'quotes';
    return 'Calculation moved into the quotation.';
  };

  H.kcSheet = () => {
    const v = kcRead(), c = kcCompute(v);
    if (!RS) RS = sheetDefaults();
    RS.rows = RS.rows.filter(r => r.f || r.t || r.r);
    RS.rows.push({ s: /container/i.test(v.vt) ? SHEET_SERVICES[0] : /tipper/i.test(v.vt) ? SHEET_SERVICES[1] : SHEET_SERVICES[2],
      u: 'Per trip', f: v.from, t: v.to, v: v.vt, k: c.km || '', r: c.fr ? c.fr.toFixed(2) : '' });
    location.hash = 'sheets';
    return 'Route added to the rate sheet.';
  };

  /* =================== RATE CARD + STANDARD CHARGES =================== */
  H.rcSave = async i => {
    throw new Error('Vehicle rate editing is temporarily read-only pending production database integration.');
  };

  H.scSave = async id => {
    throw new Error('Standard charge editing is temporarily read-only pending production database integration.');
  };

  H.scAdd = async f => {
    throw new Error('Adding standard charges is temporarily disabled pending production database integration.');
  };

  H.rcPrint = () => {
    const km = Number(co().min_trip_km) || 50;
    const priced = CAT_ROWS.filter(r => r.rate > 0 || r.min > 0);
    const body = groups(priced).map(g => `<tr><th colspan="4" style="background:#fff3d6">${E(g.name)}</th></tr>` +
      g.rows.map(r => `<tr><td>${E(r.name)}</td><td>${E(r.capacity || '')}</td>
        <td class="n">${r.rate ? money(r.rate) + ' / km' : '-'}</td>
        <td class="n">${money(r.min != null && r.min > 0 ? r.min : r.rate * km)}</td></tr>`).join('')).join('');
    const charges = (D.charges || []).filter(c => c.active !== false && Number(c.amount) > 0);
    return printDoc('Rate card', docShell('RATE CARD', `<div>Effective: ${E(dmy(today()))}</div>`,
      (priced.length
        ? `<table><tr><th>Vehicle type</th><th>Typical capacity</th><th class="n">Freight rate (₹/km)</th><th class="n">Minimum per trip (${km} km) (₹)</th></tr>${body}</table>`
        : '<p>Enter freight rates in the Rate card first.</p>') +
      (charges.length ? `<table><tr><th>Other services</th><th>Basis</th><th class="n">Charge (₹)</th></tr>${charges.map(c =>
        `<tr><td>${E(c.name)}</td><td>${E(c.unit)}</td><td class="n">${money(c.amount)}</td></tr>`).join('')}</table>` : '') +
      notes(['Rates exclude GST unless stated.', `Common minimum billable trip distance for all vehicles is ${km} km.`,
        'Each trip is confirmed in writing before dispatch.', 'Vehicles are arranged through Daily Haulage’s verified partner vehicle network.'])));
  };

  const rates = () => {
    const km = Number(co().min_trip_km) || 50;
    return `<div class="bar" style="margin-bottom:10px">${btn('Print rate card', 'rcPrint', '', 'p')}</div>
      <small>Rate per km and minimum freight per trip (blank minimum = rate × ${km} km). The calculator and quotation builder fetch these automatically. ${CAT_ROWS.length} vehicle types are available to clients and partners; set a rate for each one you quote.</small>` +
      groups(CAT_ROWS.map((r, i) => ({ ...r, i }))).map(g => `<h2>${E(g.name)}</h2>` + tbl(
        ['Vehicle type', 'Capacity', 'Rate (₹ per km)', `Minimum (₹, ${km} km)`, ''],
        g.rows.map(r => [
          `<b>${E(r.name)}</b>${r.code ? '<small>' + E(r.code) + '</small>' : ''}`, E(r.capacity || '-'),
          `<input id="rc-r-${r.i}" type="number" min="0" step="any" value="${r.rate || ''}" placeholder="not set" style="width:110px">`,
          `<input id="rc-m-${r.i}" type="number" min="0" step="any" value="${r.min != null ? r.min : ''}" placeholder="${r.rate ? r2(r.rate * km) : 'auto'}" style="width:110px">`,
          btn('Save', 'rcSave', r.i, 'p')
        ]))).join('') +
      '<h2>Other service charges</h2>' + tbl(['Service', 'Basis', 'Charge (₹)', 'Active', ''],
        (D.charges || []).map(c => [
          `<input id="sc-n-${c.id}" value="${E(c.name)}" maxlength="100">`,
          `<select id="sc-u-${c.id}">${opt(UNITS, c.unit)}</select>`,
          `<input id="sc-a-${c.id}" type="number" min="0" step="any" value="${c.amount == null ? '' : c.amount}" style="width:110px">`,
          `<input id="sc-x-${c.id}" type="checkbox" ${c.active !== false ? 'checked' : ''} aria-label="Active">`,
          btn('Save', 'scSave', c.id, 'p')
        ]), 'No standard charges.') +
      `<div class="c" style="margin-top:12px"><b>Add a service</b><form class="fm" style="margin-top:8px" onsubmit="return sub(event,'scAdd')">
        ${inp('name', 'Service', 'text', 'required maxlength="100"')}
        <label>Basis<select name="unit">${opt(UNITS, 'per trip')}</select></label>
        ${inp('amount', 'Charge (₹)', 'number', 'min="0" step="any"')}<button class="b p">Add</button></form></div>`;
  };

  /* =================== CUSTOMER RATE SHEETS =================== */
  const addDaysISO = n => { const d = new Date(); d.setDate(d.getDate() + n);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

  const sheetDefaults = () => ({ customer: '', attn: '', valid: addDaysISO(15), terms: co().quote_terms || '',
    rows: [{ s: SHEET_SERVICES[0], u: 'Per trip', f: '', t: '', v: '', k: '', r: '' }] });

  const rsRead = () => {
    const f = document.getElementById('rsf');
    if (!f || !RS) return;
    const e = f.elements, n = Number(e.n.value || 0);
    RS.customer = e.customer.value; RS.attn = e.attn.value; RS.valid = e.valid.value; RS.terms = e.terms.value;
    RS.rows = Array.from({ length: n }, (_, i) => ({ s: e['s' + i].value, u: e['u' + i].value, f: e['f' + i].value,
      t: e['t' + i].value, v: e['v' + i].value, k: e['k' + i].value, r: e['r' + i].value }));
  };

  H.rsAdd = () => { rsRead(); RS.rows.push({ s: SHEET_SERVICES[0], u: 'Per trip', f: '', t: '', v: '', k: '', r: '' }); return ''; };
  H.rsDel = i => { rsRead(); if (RS.rows.length > 1) RS.rows.splice(Number(i), 1); return ''; };
  H.rsNew = () => { RS = sheetDefaults(); return ''; };

  H.rsSave = async f => {
    throw new Error('Saving customer rate sheets is temporarily disabled pending production database integration.');
  };

  H.rsPrint = id => {
    const s = (D.rateSheets || []).find(x => String(x.id) === String(id));
    if (!s) throw new Error('Rate sheet not found.');
    const terms = String(s.terms || '').split('\n').filter(x => x.trim());
    return printDoc(s.sheet_no, docShell('RATE SHEET',
      `<div>No: <b>${E(s.sheet_no)}</b></div><div>Date: ${E(dmy(String(s.created_at).slice(0, 10)))}</div>
       <div>Valid until: <b>${E(dmy(s.valid_until))}</b></div>`,
      `<div class="box"><small>Prepared for</small><br><b>${E(s.customer)}</b>${s.attention ? '<br>Kind attention: ' + E(s.attention) : ''}</div>
       <table><tr><th>#</th><th>Service</th><th>Route</th><th>Vehicle or load</th><th>Basis</th><th class="n">Rate (₹)</th></tr>
       ${(s.rows || []).map((r, i) => `<tr><td>${i + 1}</td><td>${E(r.service)}</td><td>${E(r.from)} to ${E(r.to)}${r.km ? '<br><small>' + E(r.km) + ' km</small>' : ''}</td>
         <td>${E(r.vehicle || '')}</td><td>${E(r.unit)}</td><td class="n">${r.rate ? money(r.rate) : '-'}</td></tr>`).join('')}</table>
       ${terms.length ? `<div class="box"><small>Terms</small><div class="sm">${E(terms.join('\n'))}</div></div>` : ''}`));
  };

  const sheets = () => {
    if (!RS) RS = sheetDefaults();
    return `<div class="c" style="margin-bottom:14px"><b>New customer rate sheet</b>
      <form id="rsf" style="margin-top:8px" onsubmit="return sub(event,'rsSave')">
        <input type="hidden" name="n" value="${RS.rows.length}">
        <div class="fm">
          <label>Customer name<input name="customer" value="${E(RS.customer)}" required maxlength="150"></label>
          <label>Kind attention (name, designation)<input name="attn" value="${E(RS.attn)}" maxlength="150"></label>
          <label>Valid until<input name="valid" type="date" value="${E(RS.valid)}"></label>
        </div>
        <div class="w" style="margin-top:10px"><table><tr><th>Service</th><th>Basis</th><th>From</th><th>To</th><th>Vehicle or load</th><th>km</th><th>Rate (₹)</th><th></th></tr>
        ${RS.rows.map((r, i) => `<tr>
          <td><select name="s${i}">${opt(SHEET_SERVICES, r.s)}</select></td>
          <td><select name="u${i}">${opt(SHEET_UNITS, r.u)}</select></td>
          <td><input name="f${i}" value="${E(r.f)}" style="width:110px"></td><td><input name="t${i}" value="${E(r.t)}" style="width:110px"></td>
          <td><select name="v${i}"><option value="">—</option>${catOptions(r.v)}</select></td>
          <td><input name="k${i}" type="number" min="0" step="any" value="${E(r.k)}" style="width:80px"></td>
          <td><input name="r${i}" type="number" min="0" step="any" value="${E(r.r)}" style="width:100px"></td>
          <td>${RS.rows.length > 1 ? btn('✕', 'rsDel', i, 'x') : ''}</td></tr>`).join('')}</table></div>
        <div style="margin:6px 0">${btn('+ Add route', 'rsAdd', '')}</div>
        <label>Terms (one per line)<textarea name="terms" rows="5">${E(RS.terms)}</textarea></label>
        <button class="b p">Save rate sheet</button>${btn('Start over', 'rsNew', '')}
      </form></div>
      <h2>Saved rate sheets</h2>` + tbl(['Sheet', 'Customer', 'Routes', 'Valid until', ''],
      (D.rateSheets || []).map(s => [`<b>${E(s.sheet_no)}</b><small>${E(dmy(String(s.created_at).slice(0, 10)))}</small>`,
        E(s.customer), (s.rows || []).length, E(dmy(s.valid_until)), btn('Print', 'rsPrint', s.id)]),
      'No rate sheets saved yet.');
  };

  /* =================== PARTNER RENTAL RATE CARD (staff only) =================== */
  const rentalOf = name => (D.rentalRates || []).find(r => r.category === name) || {};
  const avgKm = () => Number(RENT.km) || Number(co().avg_rental_km) || 2500;
  const rentTitle = t => t === 'wd' ? 'WITH DRIVER' : t === 'both' ? 'WITH DRIVER & WITHOUT DRIVER' : 'WITHOUT DRIVER';

  H.rentType = f => { RENT.type = f.type || 'wo'; RENT.km = f.km || ''; return ''; };

  H.rentSave = async i => {
    throw new Error('Partner rental rate editing is temporarily read-only pending production database integration.');
  };

  H.rentPrint = () => {
    const km = avgKm(), t = RENT.type;
    const rows = CAT_ROWS.filter(r => { const x = rentalOf(r.name); return Number(x.rent_km_wo) > 0 || Number(x.rent_km_wd) > 0; });
    if (!rows.length) throw new Error('Set at least one rental rate first.');
    const cells = rate => `<td class="n">${rate ? money(rate) : '-'}</td><td class="n"><b>${rate ? money(rate * km) : '-'}</b></td>`;
    const head = (t !== 'wd' ? '<th class="n">Without driver (₹/km)</th><th class="n">Monthly rent (₹)</th>' : '') +
      (t !== 'wo' ? '<th class="n">With driver (₹/km)</th><th class="n">Monthly rent (₹)</th>' : '');
    const terms = [t !== 'wd' ? 'Without driver: driver cost is borne by the vehicle partner.' : '',
      t !== 'wo' ? 'With driver: a driver is provided with the vehicle and the driver’s wages are included in the rate.' : '',
      `Average monthly running considered: ${km.toLocaleString('en-IN')} km per vehicle.`,
      'Rates are per km running per month for partner vehicles.', 'Rental rates exclude GST unless stated.',
      `Common minimum billable trip distance for all vehicles is ${Number(co().min_trip_km) || 50} km.`,
      'Vehicles are arranged through Daily Haulage’s verified partner vehicle network.'].filter(Boolean);
    return printDoc('Rental rate card', docShell('VEHICLE PARTNER RENTAL RATE CARD',
      `<div>${rentTitle(t)}</div><div>Effective: ${E(dmy(today()))}</div>`,
      `<table><tr><th>Vehicle type</th>${head}</tr>${rows.map(r => { const x = rentalOf(r.name);
        return `<tr><td>${E(r.name)}</td>${t !== 'wd' ? cells(Number(x.rent_km_wo)) : ''}${t !== 'wo' ? cells(Number(x.rent_km_wd)) : ''}</tr>`; }).join('')}</table>
       ${notes(terms)}`));
  };

  const rental = () => {
    const km = avgKm();
    const cell = rate => rate > 0 ? money(rate * km) : '-';
    return `<div class="c"><form class="fm" onsubmit="return sub(event,'rentType')">
      <label>Show on rental rate card<select name="type">
        <option value="wo" ${RENT.type === 'wo' ? 'selected' : ''}>Without driver</option>
        <option value="wd" ${RENT.type === 'wd' ? 'selected' : ''}>With driver</option>
        <option value="both" ${RENT.type === 'both' ? 'selected' : ''}>Both (with and without driver)</option></select></label>
      <label>Average monthly km (all vehicles)<input name="km" type="number" min="1" step="any" value="${E(RENT.km || co().avg_rental_km || 2500)}"></label>
      <div style="align-self:end"><button class="b p">Update</button>${btn('Print rental rate card', 'rentPrint', '')}</div></form>
      <small>Staff only: partner rental rates are never shown to clients. Monthly rent = rate per km × ${km.toLocaleString('en-IN')} km.</small></div>` +
      groups(CAT_ROWS.map((r, i) => ({ ...r, i }))).map(g => `<h2>${E(g.name)}</h2>` + tbl(
        ['Vehicle type', 'Without driver (₹/km)', 'Monthly rent', 'With driver (₹/km)', 'Monthly rent', ''],
        g.rows.map(r => { const x = rentalOf(r.name); return [
          `<b>${E(r.name)}</b>`,
          `<input id="rent-wo-${r.i}" type="number" min="0" step="any" value="${x.rent_km_wo == null ? '' : x.rent_km_wo}" placeholder="not set" style="width:100px">`, cell(Number(x.rent_km_wo)),
          `<input id="rent-wd-${r.i}" type="number" min="0" step="any" value="${x.rent_km_wd == null ? '' : x.rent_km_wd}" placeholder="not set" style="width:100px">`, cell(Number(x.rent_km_wd)),
          btn('Save', 'rentSave', r.i, 'p')]; }))).join('');
  };

  // Fill the calculator result as soon as the page is drawn
  document.addEventListener('dh:render', () => {
    if (document.getElementById('kc') && window.kcUpdate) window.kcUpdate();
  });

  const ALL = {
    calc: { t: 'Rate Calculator', v: calc }, rates: { t: 'Rate Card and Charges', v: rates },
    sheets: { t: 'Customer Rate Sheets', v: sheets }, rental: { t: 'Partner Rental Rates', v: rental }
  };

  return { pages: keys => Object.fromEntries(keys.map(k => [k, ALL[k]])), kcCompute };
})();
