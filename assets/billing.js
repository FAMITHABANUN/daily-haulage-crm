/* =========================================================
   BILLING DESK MODULE
   Numbered quotations and GST invoices, payment records, client
   billing details and company settings. Used by billing.html and
   (print only) by client.html. All amounts and numbers are created
   by database functions (migration 0002); this file renders them.
   ========================================================= */

const BILL = (() => {
  const STATES = ['Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh',
    'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala',
    'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha',
    'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh',
    'Uttarakhand', 'West Bengal', 'Delhi', 'Jammu and Kashmir', 'Ladakh', 'Puducherry',
    'Chandigarh', 'Andaman and Nicobar Islands', 'Dadra and Nagar Haveli and Daman and Diu',
    'Lakshadweep'];
  const PAY_MODES = ['UPI', 'Bank transfer (NEFT/RTGS/IMPS)', 'Cheque', 'Cash'];
  const GST_RATES = [0, 5, 12, 18, 28];
  const NEEDS_QUOTE = r => ['Submitted', 'Under Review'].includes(r.st) || /Reject/i.test(r.st);

  const DEFAULT_CO = {
    legal_name: 'Daily Haulage', gstin: '', pan: '', address: '', state: 'Tamil Nadu',
    phone: '', email: '', bank_name: '', bank_account: '', bank_ifsc: '', upi_id: '',
    sac_code: '996511', default_gst: 18, min_trip_km: 50, avg_rental_km: 2500, quote_valid_days: 7, payment_terms_days: 15,
    quote_terms: '', invoice_terms: ''
  };

  let QB = null;          // quotation builder state
  let INVF = 'unpaid';    // invoice filter
  let PAYING = null;      // invoice being paid
  let CLEDIT = null;      // client being edited
  let subscribed = false;

  const co = () => ({ ...DEFAULT_CO, ...(D.company || {}) });
  const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
  const money = n => '₹' + r2(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const dmy = d => /^\d{4}-\d{2}-\d{2}/.test(d || '') ? d.slice(8, 10) + '-' + d.slice(5, 7) + '-' + d.slice(0, 4) : (d || '-');
  const invTotal = i => i.total || r2(i.amt + i.gst);
  const unpaid = i => !/^paid$/i.test(i.st);
  const paysOf = id => (D.payments || []).filter(p => p.invoice_id === id);
  const paidOf = i => r2(paysOf(i.id).reduce((a, p) => a + Number(p.amount || 0), 0));
  const balanceOf = i => unpaid(i) ? r2(Math.max(0, i.balance_due == null ? invTotal(i) - paidOf(i) : i.balance_due)) : 0;
  const overdue = i => unpaid(i) && i.due && i.due < today();
  const month = () => today().slice(0, 7);
  const must = ({ error }) => { if (error) throw new Error(error.message); };

  /* ---------- amount in words (Indian numbering) ---------- */
  const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven',
    'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const b100 = n => n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : '');
  const b1000 = n => n < 100 ? b100(n) : ONES[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' + b100(n % 100) : '');

  const inWords = amount => {
    const total = Math.round((Number(amount) || 0) * 100);
    let rupees = Math.floor(total / 100);
    const paise = total % 100;
    if (!total) return 'Indian Rupees Zero Only';

    const parts = [];
    const crore = Math.floor(rupees / 1e7); rupees %= 1e7;
    const lakh = Math.floor(rupees / 1e5); rupees %= 1e5;
    const thousand = Math.floor(rupees / 1e3); rupees %= 1e3;
    if (crore) parts.push(b1000(crore) + ' Crore');
    if (lakh) parts.push(b100(lakh) + ' Lakh');
    if (thousand) parts.push(b100(thousand) + ' Thousand');
    if (rupees) parts.push(b1000(rupees));

    return 'Indian Rupees ' + (parts.join(' ') || 'Zero') +
      (paise ? ' and ' + b100(paise) + ' Paise' : '') + ' Only';
  };

  /* ---------- GST helpers ---------- */
  const clientOf = id => {
    if (CURRENT_USER && id === CURRENT_USER.id) return CURRENT_PROFILE;
    return (D.profiles || []).find(p => p.id === id) || {};
  };

  const taxTypeFor = client => {
    const a = String(co().state || '').trim().toLowerCase();
    const b = String(client.state || '').trim().toLowerCase();
    return a && b && a !== b ? 'inter' : 'intra';
  };

  const split = (base, rate, type) => {
    const gstTotal = r2(base * rate / 100);
    if (type === 'inter') return { igst: gstTotal, cgst: 0, sgst: 0, total: gstTotal };
    const half = r2(gstTotal / 2);
    return { igst: 0, cgst: half, sgst: r2(gstTotal - half), total: gstTotal };
  };

  /* ---------- data ---------- */
  EXTRA_LOADERS.push(async () => {
    if (![...BILLING_ROLES, 'client'].includes(CURRENT_PROFILE.role)) return;

    if (!subscribed) {
      subscribed = true;
      EXTRA_TABLES.push('invoice_payments');
    }

    const isBillingStaff = BILLING_ROLES.includes(CURRENT_PROFILE.role);
    const settingKeys = isBillingStaff
      ? null
      : ['gst_percent', 'support_phone'];

    let settingsQuery = sb.from('settings').select('key,value');
    if (settingKeys) settingsQuery = settingsQuery.in('key', settingKeys);

    const settingsResult = await settingsQuery;
    const settingMap = Object.fromEntries(
      (settingsResult.error ? [] : (settingsResult.data || []))
        .map(row => [row.key, row.value])
    );

    D.company = {
      ...DEFAULT_CO,
      default_gst: Number(settingMap.gst_percent ?? DEFAULT_CO.default_gst),
      phone: settingMap.support_phone || '',
      bank_name: isBillingStaff ? settingMap.bank_name || '' : '',
      bank_account: isBillingStaff ? settingMap.bank_account_no || '' : '',
      bank_account_name: isBillingStaff ? settingMap.bank_account_name || '' : '',
      bank_ifsc: isBillingStaff ? settingMap.bank_ifsc || '' : '',
      upi_id: isBillingStaff ? settingMap.upi_id || '' : '',
      legal_name: 'Daily Haulage'
    };

    const soft = async (query, fallback = []) => {
      const result = await query;
      return result.error ? fallback : (result.data || fallback);
    };

    D.charges = [];
    D.rentalRates = [];
    D.rateSheets = [];
    D.costs = {};

    D.payments = await soft(
      sb.from('invoice_payments').select('*')
        .order('paid_at', { ascending: false }).limit(5000)
    );
  });

  /* ---------- printable documents ---------- */
  const DOC_CSS = `
    *{box-sizing:border-box}body{margin:0;padding:24px;font:13px/1.45 "Segoe UI",Arial,sans-serif;color:#0b1f3f;background:#fff}
    .doc{max-width:800px;margin:0 auto;border:1px solid #cfd6e4;padding:26px}
    .hd{display:flex;justify-content:space-between;gap:20px;border-bottom:4px solid #f5a300;padding-bottom:12px}
    .hd img{height:54px;width:auto}.hd .co{text-align:right;font-size:12px;color:#44506a}.hd .co b{font-size:15px;color:#0b1f3f}
    h1{margin:16px 0 6px;font-size:20px;letter-spacing:.5px}
    .meta{display:grid;grid-template-columns:1fr 1fr;gap:6px 24px;margin:8px 0 14px}
    .box{border:1px solid #cfd6e4;padding:10px 12px;border-radius:4px;margin-bottom:12px}.box small{color:#62708a}
    table{width:100%;border-collapse:collapse;margin:6px 0}th,td{border:1px solid #cfd6e4;padding:6px 8px;text-align:left;vertical-align:top}
    th{background:#eef2f9;font-size:12px}td.n,th.n{text-align:right;white-space:nowrap}
    .tot{width:55%;margin-left:auto}.tot td{border-color:#cfd6e4}.tot tr.g td{font-weight:700;background:#fff3d6}
    .w{margin:10px 0;font-style:italic}.sm{font-size:12px;color:#44506a;white-space:pre-line}
    .sig{margin-top:34px;text-align:right}.warn{background:#fff3d6;border:1px solid #f5a300;padding:6px 10px;margin:8px 0;font-size:12px}
    .noprint{text-align:center;margin:18px}.noprint button{font:inherit;padding:8px 20px;cursor:pointer}
    @media print{body{padding:0}.doc{border:0;padding:0}.noprint{display:none}}`;

  const printDoc = (title, body) => {
    const w = window.open('', '_blank');
    if (!w) throw new Error('Pop-up blocked. Allow pop-ups for this site to print documents.');
    w.document.write('<!doctype html><html lang="en"><head><meta charset="utf-8"><title>' + E(title) +
      '</title><style>' + DOC_CSS + '</style></head><body>' + body +
      '<div class="noprint"><button onclick="window.print()">Print / Save as PDF</button></div></body></html>');
    w.document.close();
    return 'Document opened.';
  };

  const logoUrl = () => new URL('assets/logo-wide.png', location.href).href;

  const header = () => {
    const c = co();
    return `<div class="hd"><img src="${E(logoUrl())}" alt="Daily Haulage">
      <div class="co"><b>${E(c.legal_name)}</b><br>${E(c.address).replace(/\n/g, '<br>')}<br>
      ${c.phone ? 'Phone: ' + E(c.phone) + '<br>' : ''}${c.email ? E(c.email) + '<br>' : ''}
      ${c.gstin ? 'GSTIN: <b>' + E(c.gstin) + '</b>' : ''}${c.pan ? ' · PAN: ' + E(c.pan) : ''}</div></div>`;
  };

  const billTo = client => `<div class="box"><small>Bill to</small><br>
    <b>${E(client.company || client.name || 'Client')}</b><br>
    ${client.billing_address ? E(client.billing_address).replace(/\n/g, '<br>') + '<br>' : ''}
    ${client.state ? 'State: ' + E(client.state) + '<br>' : ''}
    ${client.gstin ? 'GSTIN: ' + E(client.gstin) : '<small>GSTIN not provided (unregistered)</small>'}</div>`;

  const taxRows = (base, rate, type) => {
    const t = split(base, rate, type);
    return `<tr><td>Taxable value</td><td class="n">${money(base)}</td></tr>` +
      (type === 'inter'
        ? `<tr><td>IGST @ ${rate}%</td><td class="n">${money(t.igst)}</td></tr>`
        : `<tr><td>CGST @ ${rate / 2}%</td><td class="n">${money(t.cgst)}</td></tr>
           <tr><td>SGST @ ${rate / 2}%</td><td class="n">${money(t.sgst)}</td></tr>`) +
      `<tr class="g"><td>Total</td><td class="n">${money(base + t.total)}</td></tr>`;
  };

  const incomplete = () => (!co().gstin || !co().address)
    ? '<div class="warn">Company GSTIN / address not configured (Billing Desk > Company settings). This document is incomplete.</div>' : '';

  const bankBox = () => {
    const c = co();
    return (c.bank_account || c.upi_id) ? `<div class="box"><small>Payment details</small><br>
      ${c.bank_name ? E(c.bank_name) + ' · ' : ''}${c.bank_account ? 'A/c ' + E(c.bank_account) : ''}${c.bank_ifsc ? ' · IFSC ' + E(c.bank_ifsc) : ''}
      ${c.upi_id ? '<br>UPI: ' + E(c.upi_id) : ''}</div>` : '';
  };

  const quoteFor = requestId => null;

  const invoiceDoc = i => {
    const c = co();
    const client = clientOf(i.client_id);
    const type = taxTypeFor(client);
    const rate = i.amt ? r2(i.gst / i.amt * 100) : Number(c.default_gst);
    const req = i.request_id ? fr(D.req, i.request_id) : null;
    const quote = i.request_id ? quoteFor(i.request_id) : null;

    let lines;
    if (quote && r2(quote.subtotal) === r2(i.amt)) {
      lines = quote.items.map(it => [it.desc, it.qty, it.rate, it.amount]);
    } else {
      const desc = req
        ? `Transportation of goods: ${req.from} to ${req.to} (${req.cat}) · Request #${req.id}`
        : i.subscription_id
          ? 'Fleet subscription charges · Subscription #' + i.subscription_id
          : E(i.type || 'Transport services');
      lines = [[desc, 1, i.amt, i.amt]];
    }

    const pays = paysOf(i.id);
    const paidBlock = (pays.length
      ? `<table class="tot">${pays.map(p => `<tr><td>Received ${E(dmy(p.paid_at))} · ${E(p.payment_method)}${p.reference_number ? ' · ' + E(p.reference_number) : ''}</td>
          <td class="n">− ${money(p.amount)}</td></tr>`).join('')}
          <tr class="g"><td>${unpaid(i) ? 'Balance due' : 'Balance (PAID)'}</td><td class="n">${money(balanceOf(i))}</td></tr></table>`
      : '') +
      (unpaid(i) ? '' : '<div class="box"><b>PAID IN FULL</b></div>');

    return `<div class="doc">${header()}${incomplete()}
      <h1>${i.gst > 0 ? 'TAX INVOICE' : 'INVOICE'}</h1>
      <div class="meta"><div>Invoice no: <b>${E(i.inv_no || '(not numbered)')}</b></div><div>Date: ${E(dmy(i.issued))}</div>
        <div>${req ? 'Request: #' + E(req.id) : E(i.ref)}</div><div>Due date: <b>${E(dmy(i.due))}</b></div>
        <div>Place of supply: ${E(client.state || c.state)}</div><div>SAC: ${E(c.sac_code)}</div></div>
      ${billTo(client)}
      <table><tr><th>#</th><th>Description</th><th class="n">Qty</th><th class="n">Rate</th><th class="n">Amount</th></tr>
      ${lines.map((l, n) => `<tr><td>${n + 1}</td><td>${E(l[0])}</td><td class="n">${E(l[1])}</td>
        <td class="n">${money(l[2])}</td><td class="n">${money(l[3])}</td></tr>`).join('')}</table>
      <table class="tot">${taxRows(i.amt, rate, type)}</table>
      <div class="w">${E(inWords(invTotal(i)))}</div>
      ${paidBlock}
      ${unpaid(i) ? bankBox() : ''}
      <div class="box"><small>Terms</small><div class="sm">${E(c.invoice_terms)}</div></div>
      <div class="sig">For <b>${E(c.legal_name)}</b><br><br><br>Authorised signatory</div></div>`;
  };

  H.printQuote = id => {
    const q = fr(D.req, id);
    if (!q || !['Quotation Sent', 'Accepted'].includes(q.st)) {
      throw new Error('No issued quotation exists for this request.');
    }

    const client = clientOf(q.client_id);
    const html = `<div class="doc">
      <h2>Quotation</h2>
      <p><b>Request:</b> #${E(q.id)}</p>
      <p><b>Client:</b> ${E(q.client || client.name || '')}</p>
      <p><b>Route:</b> ${E(q.from || '')} → ${E(q.to || '')}</p>
      <p><b>Vehicle:</b> ${E(q.cat || 'Not specified')}</p>
      <p><b>Cargo:</b> ${E(q.cargo || '')}</p>
      <hr>
      <h3>Quotation amount: ${E(money(q.amt))}</h3>
      <p><b>Status:</b> ${E(q.st)}</p>
      <p><small>This document reflects the quotation amount recorded for this request.</small></p>
    </div>`;

    return printDoc('Quotation - Request ' + q.id, html);
  };

  H.printProforma = id => {
    throw new Error('Proforma invoices are not supported by the current production database.');
  };

  H.printInvoice = id => {
    const i = fr(D.inv, id);
    if (!i) throw new Error('Invoice not found.');
    return printDoc(i.inv_no || 'Invoice', invoiceDoc(i));
  };

  /* ---------- freight rule (50 km minimum trip) ----------
     Freight = the larger of: distance x rate, the vehicle's minimum freight,
     and rate x minimum trip km. A round trip doubles distance and minimum. */
  const freightCalc = (name, dist, mode) => {
    const row = CAT_ROWS.find(x => x.name === name) || {};
    const rate = Number(row.rate) || 0;
    const trip = mode === 2 ? 2 : 1;
    const minKm = (Number(co().min_trip_km) || 50) * trip;
    const km = (Number(dist) || 0) * trip;
    const autoMin = rate * minKm;
    const minFreight = row.min > 0 ? row.min : autoMin;
    const amount = km > 0 ? Math.max(km * rate, minFreight, autoMin) : minFreight;

    return {
      rate, trip, km, minKm, minFreight, amount: r2(amount),
      minKmApplied: km > 0 && km < minKm && rate > 0,
      minFreightApplied: km > 0 && km * rate < minFreight && km >= minKm
    };
  };

  const freightLabel = (route, f) => {
    let d = 'Freight' + (route ? ': ' + route : '');
    if (f.minKmApplied) {
      d += ` (${f.km} km actual, ${f.minKm} km min trip applied @ ${money(f.rate)}/km)`;
    } else if (f.minFreightApplied) {
      d += ` (minimum freight ${money(f.minFreight)} applied)`;
    } else if (f.km > 0 && f.rate > 0) {
      d += ` (${f.km} km @ ${money(f.rate)}/km${f.trip === 2 ? ', round trip' : ''})`;
    } else if (f.rate > 0) {
      d += ` (${f.minKm} km min trip @ ${money(f.rate)}/km)`;
    }
    return d;
  };

  /* ---------- production-compatible quotation builder ---------- */

  window.qbPreview = () => {
    const f = document.getElementById('qb');
    const out = document.getElementById('qb-total');
    if (!f || !out) return;

    const amount = Number(f.elements.amount.value || 0);
    out.textContent = Number.isFinite(amount) && amount > 0
      ? `Quotation amount: ${money(amount)}`
      : 'Enter a valid quotation amount.';
  };

  H.qbStart = id => {
    if (!['admin', 'ops'].includes(CURRENT_PROFILE.role)) {
      throw new Error('Only Admin or Ops can send quotations under the current production permissions.');
    }

    const r = fr(D.req, id);
    if (!r) throw new Error('Request not found.');
    if (r.st !== 'Under Review') {
      throw new Error('The request must be Under Review before a quotation can be sent.');
    }

    QB = {
      req: r.id,
      amount: r.amt > 0 ? String(r.amt) : ''
    };

    location.hash = 'quotes';
    return '';
  };

  H.qbCancel = () => {
    QB = null;
    return '';
  };

  H.quoteSend = async f => {
    if (!['admin', 'ops'].includes(CURRENT_PROFILE.role)) {
      throw new Error('Only Admin or Ops can send quotations.');
    }

    const id = Number(f.req);
    const amount = Number(f.amount);

    if (!Number.isSafeInteger(id) || id <= 0) {
      throw new Error('Invalid request number.');
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error('Enter a quotation amount greater than zero.');
    }

    const request = fr(D.req, id);
    if (!request || request.st !== 'Under Review') {
      throw new Error('This request is no longer Under Review. Refresh and check its status.');
    }

    const quoteVehicle = request.cat;
    const approvedVehicle = CAT_ROWS.find(x => x.name === quoteVehicle);
    if (!approvedVehicle || !(Number(approvedVehicle.rate) > 0 || Number(approvedVehicle.min) > 0)) {
      throw new Error('Quotation blocked: this vehicle has no approved rate in the production rate card. Please confirm an approved rate first.');
    }

    await DH.rpc('admin_send_quote', {
      p_id: id,
      p_amount: amount
    });

    QB = null;
    await DH.refresh();
    return 'Quotation sent successfully.';
  };

  const builder = () => {
    if (!QB) return '';

    const r = fr(D.req, QB.req);
    if (!r) return '<div class="warn">The selected request could not be found.</div>';

    return `<div class="c" style="margin-bottom:14px">
      <b>Quotation for request #${E(r.id)}</b>
      <small>${E(r.client || '')} · ${E(r.from || '')} → ${E(r.to || '')}</small>
      <small>Vehicle requested: ${E(r.cat || 'Not specified')} · ${E(r.cargo || '')}</small>
      <form id="qb" style="margin-top:10px" oninput="qbPreview()" onsubmit="return sub(event,'quoteSend')">
        <input type="hidden" name="req" value="${E(r.id)}">
        <label>Quotation amount (₹)
          <input name="amount" type="number" min="0.01" step="0.01"
            value="${E(QB.amount)}" required>
        </label>
        <p id="qb-total">${QB.amount ? 'Quotation amount: ' + E(money(Number(QB.amount))) : 'Enter a valid quotation amount.'}</p>
        <button class="b p">Send quotation to client</button>
        ${btn('Cancel', 'qbCancel', '')}
      </form>
    </div>`;
  };
  /* ---------- invoices, payments, client details, settings ---------- */
  H.invFilter = f => { INVF = f; return ''; };
  H.payStart = id => { PAYING = id; return ''; };
  H.payCancel = () => { PAYING = null; return ''; };

  H.paySave = async f => {
    await DH.rpc('billing_record_payment', {
      p_invoice_id: Number(f.id), p_amount: Number(f.amount), p_payment_method: f.mode, p_reference_number: f.ref || '', p_notes: ''
    });
    PAYING = null;
    await DH.refresh();
    return 'Payment recorded.';
  };

  H.clStart = id => { CLEDIT = id; return ''; };
  H.clCancel = () => { CLEDIT = null; return ''; };
  H.clSave = async f => {
    throw new Error('Client billing details are read-only until a secure production update method is implemented.');
  };

  H.setSave = async f => {
    throw new Error('Company settings are read-only until an approved production update method is implemented.');
  };

  const statesList = '<datalist id="states">' + STATES.map(s => `<option value="${E(s)}">`).join('') + '</datalist>';

  const ov = () => {
    const t = today(), all = D.inv;
    const open = all.filter(unpaid);
    const bal = list => r2(list.reduce((a, i) => a + balanceOf(i), 0));
    const age = i => Math.floor((new Date(t) - new Date(i.due || t)) / 864e5);
    const bucket = (lo, hi) => open.filter(i => i.due && age(i) >= lo && age(i) <= hi);
    const issued = all.filter(i => (i.issued || '').startsWith(month()));
    const collected = (D.payments || []).filter(p => (p.paid_at || '').startsWith(month()))
      .reduce((a, p) => a + Number(p.amount || 0), 0);

    const byClient = {};
    open.forEach(i => { byClient[i.client] = (byClient[i.client] || 0) + balanceOf(i); });

    return (co().gstin && co().address ? '' :
      '<div class="c" style="border-left:5px solid var(--am);margin-bottom:12px"><b>Complete company settings</b><small>GSTIN or address is missing, so quotations and invoices print incomplete. Ask an admin to fill Company settings.</small></div>') +
      kp([
        ['Awaiting quotation', D.req.filter(r => r.st === 'Under Review').length],
        ['Issued quotations', D.req.filter(r => ['Quotation Sent', 'Accepted'].includes(r.st)).length],
        ['Invoiced this month', inr(r2(issued.reduce((a, i) => a + invTotal(i), 0)))],
        ['Collected this month', inr(r2(collected))],
        ['Outstanding', inr(bal(open))],
        ['Overdue', inr(bal(open.filter(overdue)))]
      ]) +
      '<h2>Receivables ageing (balance due)</h2>' + tbl(['Bucket', 'Invoices', 'Amount'], [
        ['Not yet due', open.filter(i => !overdue(i)).length, inr(bal(open.filter(i => !overdue(i))))],
        ['1-30 days overdue', bucket(1, 30).length, inr(bal(bucket(1, 30)))],
        ['31-60 days overdue', bucket(31, 60).length, inr(bal(bucket(31, 60)))],
        ['61+ days overdue', bucket(61, 99999).length, inr(bal(bucket(61, 99999)))]
      ]) +
      '<h2>Outstanding by client</h2>' + tbl(['Client', 'Outstanding'],
        Object.entries(byClient).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([c, v]) => [E(c), inr(v)]),
        'No outstanding invoices.');
  };

  const quotes = () => {
    const todo = D.req.filter(r => r.st === 'Under Review');
    const issued = D.req.filter(r =>
      ['Quotation Sent', 'Accepted'].includes(r.st));

    return builder() +
      '<h2>Requests awaiting quotation</h2>' +
      tbl(['#', 'Client / route', 'Requirement', 'Status', ''],
        todo.map(r => [
          r.id,
          `<b>${E(r.client)}</b><small>${E(r.from)} → ${E(r.to)}</small>`,
          `${E(r.cat)}<small>${E(r.cargo)} · ${E(dmy(r.date))}</small>`,
          bd(r.st),
          btn('Prepare quotation', 'qbStart', r.id, 'p')
        ]),
        'No requests are awaiting quotation.') +
      '<h2>Issued quotations</h2>' +
      tbl(['Request', 'Client / route', 'Vehicle', 'Amount', 'Status', ''],
        issued.map(r => [
          '#' + E(r.id),
          `<b>${E(r.client)}</b><small>${E(r.from)} → ${E(r.to)}</small>`,
          E(r.cat || '-'),
          inr(r.amt),
          bd(r.st),
          btn('Print quotation', 'printQuote', r.id)
        ]),
        'No quotations have been issued yet.');
  };
  const payPanel = () => {
    const i = PAYING && fr(D.inv, PAYING);
    if (!i) return '';
    return `<div class="c" style="margin-bottom:14px"><b>Record payment: ${E(i.inv_no || i.ref)}</b>
      <small>${E(i.client)} · Total ${inr(invTotal(i))} · Received ${inr(paidOf(i))} · Balance ${inr(balanceOf(i))}</small>
      <form class="fm" style="margin-top:8px" onsubmit="return sub(event,'paySave')">
        <input type="hidden" name="id" value="${i.id}">
        <label>Amount received (₹)<input name="amount" type="number" min="0.01" step="0.01" max="${balanceOf(i)}" value="${balanceOf(i)}" required></label>
        <label>Mode<select name="mode">${opt(PAY_MODES, 'UPI')}</select></label>
        <label>Reference / UTR / cheque no.<input name="ref" maxlength="100"></label>
        <div><button class="b p">Record payment</button>${btn('Cancel', 'payCancel', '')}</div>
      </form><small>Enter a smaller amount for an advance or part payment.</small></div>`;
  };

  const inv = () => {
    const list = D.inv.filter(i => INVF === 'all' ? true : INVF === 'paid' ? !unpaid(i)
      : INVF === 'overdue' ? overdue(i) : unpaid(i));

    return payPanel() +
      `<div class="bar" style="margin-bottom:10px">${['unpaid', 'overdue', 'paid', 'all'].map(f =>
        btn(f[0].toUpperCase() + f.slice(1), 'invFilter', "'" + f + "'", INVF === f ? 'p' : '')).join('')}</div>` +
      tbl(['Invoice', 'Client', 'Taxable', 'GST', 'Total', 'Received', 'Balance', 'Due', 'Status', ''],
        list.map(i => [
          `<b>${E(i.inv_no || '(unnumbered)')}</b><small>${E(i.ref)} · ${E(i.type || '')}</small>`,
          E(i.client), inr(i.amt), inr(i.gst), `<b>${inr(invTotal(i))}</b>`,
          inr(paidOf(i)), `<b>${inr(balanceOf(i))}</b>`, E(dmy(i.due)),
          overdue(i) ? '<span class="tag r">Overdue</span>'
            : unpaid(i) && paidOf(i) > 0 ? '<span class="tag">Part paid</span>' : bd(i.st),
          btn('Print', 'printInvoice', i.id) + (unpaid(i) ? btn('Record payment', 'payStart', i.id, 'p') : '')
        ]), 'No invoices in this view.');
  };

  const clients = () => {
    const list = (D.profiles || []).filter(p => p.role === 'client');
    const e = CLEDIT && list.find(p => p.id === CLEDIT);

    return statesList + (e ? `<div class="c" style="margin-bottom:14px"><b>Billing details: ${E(e.company || e.name)}</b>
      <form class="fm" style="margin-top:8px" onsubmit="return sub(event,'clSave')">
        <input type="hidden" name="id" value="${e.id}">
        <label>Company / billing name<input name="company" value="${E(e.company || '')}" maxlength="150"></label>
        <label>GSTIN (leave blank if unregistered)<input name="gstin" value="${E(e.gstin || '')}" maxlength="15" style="text-transform:uppercase"></label>
        <label>State<input name="state" list="states" value="${E(e.state || '')}"></label>
        <label style="grid-column:1/-1">Billing address<textarea name="address" rows="2" maxlength="500">${E(e.billing_address || '')}</textarea></label>
        <div><button class="b p">Save</button>${btn('Cancel', 'clCancel', '')}</div>
      </form></div>` : '') +
      tbl(['Client', 'GSTIN', 'State', 'Address', ''], list.map(p => [
        `<b>${E(p.company || p.name)}</b><small>${E(p.email || '')}</small>`,
        p.gstin ? E(p.gstin) : '<small>Not provided</small>', E(p.state || '-'),
        E(p.billing_address || '-'), btn('Edit', 'clStart', "'" + p.id + "'")
      ]), 'No clients found (or your account cannot list profiles).');
  };

  const settings = () => {
    if (CURRENT_PROFILE.role !== 'admin') {
      return '<div class="c"><b>Admin only</b><small>Company settings are restricted to administrators.</small></div>';
    }

    const c = co();
    const row = (label, value) =>
      `<div style="padding:8px 0;border-bottom:1px solid var(--line)">
        <small>${E(label)}</small><div><b>${E(value || 'Not configured')}</b></div>
      </div>`;

    return `<div class="c">
      <b>Production Company Settings</b>
      <small>Read-only view. Editing is disabled until a safe production update method is approved.</small>
      ${row('Company', c.legal_name)}
      ${row('GST percentage', c.default_gst + '%')}
      ${row('Bank name', c.bank_name)}
      ${row('Account name', c.bank_account_name)}
      ${row('Account number', c.bank_account)}
      ${row('IFSC', c.bank_ifsc)}
      ${row('UPI ID', c.upi_id)}
      ${row('Support phone', c.phone)}
    </div>`;
  };

  const ALL = {
    ov: { t: 'Billing Overview', v: ov }, quotes: { t: 'Quotations', v: quotes },
    inv: { t: 'Invoices and Payments', v: inv }, cl: { t: 'Client Billing Details', v: clients },
    set: { t: 'Company Settings', v: settings }
  };

  return {
    pages: keys => Object.fromEntries(keys.map(k => [k, ALL[k]])),
    inWords, split, money,
    // shared with rates.js (calculator, rate card, rate sheets, rental card)
    u: { co, r2, money, dmy, printDoc, header, freightCalc, freightLabel, STATES,
         setQuoteBuilder: v => { QB = v; }, getQuoteBuilder: () => QB }
  };
})();
