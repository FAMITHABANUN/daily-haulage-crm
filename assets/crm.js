/* =========================================================
   CRM MODULE: leads, tasks, daily log and team views.
   Shared by manager.html, teamlead.html and telecaller.html.
   What each role can see is enforced by database policies
   (migration 0002); this file only shapes the interface.
   ========================================================= */

const CRM = (() => {
  const STAT = ['New Lead', 'Contacted', 'Interested', 'Requirement Received',
    'Quotation Sent', 'Negotiation', 'Booking Confirmed', 'Completed',
    'Postponed', 'Lost', 'Do Not Contact'];
  const SRC = ['Website', 'Google Maps', 'IndiaMART', 'LinkedIn', 'Referral',
    'Social Media', 'Telecalling'];
  const FREQ = ['One-time', 'Daily', 'Weekly', 'Monthly', 'Seasonal'];
  const WON = ['Booking Confirmed', 'Completed'];
  const CLOSED = ['Completed', 'Lost', 'Do Not Contact', 'Postponed'];
  const TASK_STATUS = ['Pending', 'In progress', 'Done'];
  const LIMIT = 200;

  let LEAD_EDIT = null;        // null | 'new' | lead id
  let LF = { q: '', st: '', owner: '' };

  const me = () => CURRENT_PROFILE;
  const isMgr = () => ['admin', 'manager'].includes(me().role);
  const isLead = () => me().role === 'team_lead';
  const canAssign = () => isMgr() || isLead();

  const isOpen = l => !CLOSED.includes(l.status);
  const won = l => WON.includes(l.status);

  const addDays = n => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    return d.getFullYear() + '-' +
      String(d.getMonth() + 1).padStart(2, '0') + '-' +
      String(d.getDate()).padStart(2, '0');
  };

  const scope = () => {
    const team = D.team.filter(u => u.active);
    if (isMgr()) return team;
    if (isLead()) return team.filter(u => u.id === me().id || u.reports_to === me().id);
    return team.filter(u => u.id === me().id);
  };

  const nm = id => (D.team.find(u => u.id === id) || {}).name || 'Unassigned';
  const clean = v => { const t = String(v ?? '').trim(); return t === '' ? null : t; };
  const must = ({ error }) => { if (error) throw new Error(error.message); };
  const tag = s => `<span class="tag ${
    WON.includes(s) ? 'g' : ['Lost', 'Do Not Contact'].includes(s) ? 'r' : ''
  }">${E(s)}</span>`;

  /* ---------- helpers for forms ---------- */

  const fld = (k, label, v = '', type = 'text', extra = '') =>
    `<label>${label}<input name="${k}" type="${type}" value="${E(v)}" ${extra}></label>`;

  const sel = (k, label, items, v, blank) =>
    `<label>${label}<select name="${k}">${blank ? '<option value="">' + E(blank) + '</option>' : ''}${
      items.map(x => {
        const [val, text] = Array.isArray(x) ? x : [x, x];
        return `<option value="${E(val)}" ${val === v ? 'selected' : ''}>${E(text)}</option>`;
      }).join('')
    }</select></label>`;

  /* ---------- data loading ---------- */

  let subscribed = false;

  EXTRA_LOADERS.push(async () => {
    if (!STAFF_ROLES.includes(CURRENT_PROFILE.role)) return;

    if (!subscribed) {
      subscribed = true;
      EXTRA_TABLES.push('leads', 'tasks', 'logs');
    }

    let team;

    try {
      team = await getRows('team_directory',
        sb.from('team_directory').select('*').order('name'));
    } catch (error) {
      const p = CURRENT_PROFILE;
      team = [{ id: p.id, name: p.name, role: p.role, active: true,
        reports_to: p.reports_to || null, target: p.target || 15 }];
    }

    const [leads, tasks, logs] = await Promise.all([
      getRows('leads', sb.from('leads').select('*')
        .order('id', { ascending: false }).limit(5000)),
      getRows('tasks', sb.from('tasks').select('*')
        .order('id', { ascending: false }).limit(2000)),
      getRows('logs', sb.from('logs').select('*')
        .gte('date', addDays(-90))
        .order('date', { ascending: false }).limit(5000))
    ]);

    D.team = team;
    D.leads = leads.map(l => ({ ...l, value: Number(l.value) || 0 }));
    D.tasks = tasks;
    D.logs = logs;
  });

  /* ---------- actions ---------- */

  H.leadForm = id => { LEAD_EDIT = id; return ''; };
  H.leadCancel = () => { LEAD_EDIT = null; return ''; };

  H.editLead = id => {
    LEAD_EDIT = Number(id);
    location.hash = 'leads';
    return '';
  };

  H.setFilter = f => {
    LF = { q: String(f.q || '').trim().toLowerCase(), st: f.st || '', owner: f.owner || '' };
    return 'Filters applied.';
  };

  H.clearFilter = () => { LF = { q: '', st: '', owner: '' }; return ''; };

  H.saveLead = async f => {
    const company = String(f.company || '').trim();
    if (!company) throw new Error('Company name is required.');

    const mobile = String(f.mobile || '').trim();
    if (mobile && !/^[0-9+()\-\s]{7,18}$/.test(mobile)) {
      throw new Error('Enter a valid mobile number.');
    }

    const value = Number(f.value || 0);
    if (!Number.isFinite(value) || value < 0) throw new Error('Enter a valid estimated value.');

    const row = {
      company, contact: clean(f.contact), mobile: clean(mobile),
      industry: clean(f.industry), pickup: clean(f.pickup),
      delivery: clean(f.delivery), vehicle: clean(f.vehicle),
      cargo: clean(f.cargo), freq: clean(f.freq), source: clean(f.source),
      status: STAT.includes(f.status) ? f.status : 'New Lead',
      next_fu: f.next_fu || null, value, remarks: clean(f.remarks),
      owner_id: canAssign() ? (f.owner_id || me().id) : me().id
    };

    must(f.id
      ? await sb.from('leads').update(row).eq('id', Number(f.id))
      : await sb.from('leads').insert(row));

    LEAD_EDIT = null;
    await DH.refresh();
    return 'Lead saved.';
  };

  H.setStatus = async (id, status) => {
    if (!STAT.includes(status)) throw new Error('Invalid status.');
    must(await sb.from('leads').update({ status }).eq('id', Number(id)));
    await DH.refresh();
    return 'Status updated.';
  };

  H.setFollowUp = async (id, date) => {
    must(await sb.from('leads').update({ next_fu: date || null }).eq('id', Number(id)));
    await DH.refresh();
    return 'Follow-up date updated.';
  };

  H.delLead = async id => {
    if (!confirm('Delete this lead permanently?')) return '';
    must(await sb.from('leads').delete().eq('id', Number(id)));
    await DH.refresh();
    return 'Lead deleted.';
  };

  H.exportLeads = () => {
    const keys = ['company', 'contact', 'mobile', 'industry', 'pickup', 'delivery',
      'vehicle', 'cargo', 'freq', 'source', 'status', 'next_fu', 'value', 'remarks'];
    const cell = v => {
      let t = String(v ?? '');
      if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;   // block spreadsheet formulas
      return '"' + t.replace(/"/g, '""') + '"';
    };
    const lines = [keys.join(','), ['owner', ...keys].join(',')].slice(1);
    lines.push(...visibleLeads().map(l =>
      [cell(nm(l.owner_id)), ...keys.map(k => cell(l[k]))].join(',')));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
    a.download = 'leads.csv';
    a.click();
    return 'Leads exported.';
  };

  H.saveTask = async f => {
    const title = String(f.title || '').trim();
    if (!title) throw new Error('Enter the task.');
    if (!f.user_id) throw new Error('Choose who the task is for.');
    must(await sb.from('tasks').insert({
      title: title.slice(0, 200), user_id: f.user_id, due: f.due || null, status: 'Pending'
    }));
    await DH.refresh();
    return 'Task assigned.';
  };

  H.setTask = async (id, status) => {
    if (!TASK_STATUS.includes(status)) throw new Error('Invalid status.');
    must(await sb.from('tasks').update({ status }).eq('id', Number(id)));
    await DH.refresh();
    return 'Task updated.';
  };

  H.delTask = async id => {
    if (!confirm('Delete this task?')) return '';
    must(await sb.from('tasks').delete().eq('id', Number(id)));
    await DH.refresh();
    return 'Task deleted.';
  };

  H.saveLog = async f => {
    const date = f.date || today();
    const calls = Number(f.calls || 0), added = Number(f.added || 0);
    if (date > today()) throw new Error('The date cannot be in the future.');
    if (![calls, added].every(n => Number.isInteger(n) && n >= 0 && n <= 1000)) {
      throw new Error('Calls and leads added must be whole numbers from 0 to 1000.');
    }
    const row = { date, user_id: me().id, calls, added, notes: String(f.notes || '').slice(0, 1000) };
    const existing = D.logs.find(x => x.user_id === me().id && x.date === date);
    must(existing
      ? await sb.from('logs').update(row).eq('id', existing.id)
      : await sb.from('logs').insert(row));
    await DH.refresh();
    return existing ? 'Daily log updated.' : 'Daily log saved.';
  };

  H.setReportsTo = async f => {
    if (!f.user) throw new Error('Choose a team member.');
    await DH.rpc('manager_set_reports_to', { p_user: f.user, p_lead: f.lead || null });
    await DH.refresh();
    return 'Reporting line updated.';
  };

  /* ---------- views ---------- */

  const visibleLeads = () => D.leads.filter(l => {
    if (LF.st && l.status !== LF.st) return false;
    if (LF.owner && l.owner_id !== LF.owner) return false;
    if (LF.q) {
      const hay = [l.company, l.contact, l.mobile, l.pickup, l.delivery, l.cargo]
        .join(' ').toLowerCase();
      if (!hay.includes(LF.q)) return false;
    }
    return true;
  });

  const perf = u => {
    const wk = addDays(-6);
    const mine = D.leads.filter(l => l.owner_id === u.id);
    const logs = D.logs.filter(x => x.user_id === u.id && x.date >= wk);
    const calls = logs.reduce((a, x) => a + Number(x.calls || 0), 0);
    const added = logs.reduce((a, x) => a + Number(x.added || 0), 0);
    const target = Number(u.target || 15) * 7;
    return {
      open: mine.filter(isOpen).length, won: mine.filter(won).length,
      calls, added, target, pct: target ? Math.round(calls / target * 100) : 0
    };
  };

  const performanceTable = users => tbl(
    ['Name', 'Role', 'Open leads', 'Won', 'Calls (7 days)', 'Leads added (7 days)', 'Target (7 days)', 'Achieved'],
    users.map(u => {
      const p = perf(u);
      return [
        `<b>${E(u.name)}</b>${u.reports_to ? '<small>reports to ' + E(nm(u.reports_to)) + '</small>' : ''}`,
        E(ROLE_LABEL[u.role] || u.role), p.open, p.won, p.calls, p.added, p.target,
        `<span class="tag ${p.pct >= 100 ? 'g' : p.pct < 50 ? 'r' : ''}">${p.pct}%</span>`
      ];
    }),
    'No team members in your view.'
  );

  const dash = () => {
    const L = D.leads, t = today(), open = L.filter(isOpen);
    const due = open.filter(l => l.next_fu && l.next_fu <= t)
      .sort((a, b) => a.next_fu.localeCompare(b.next_fu));
    const calls = D.logs.filter(x => x.user_id === me().id && x.date === t)
      .reduce((a, x) => a + Number(x.calls || 0), 0);
    const total = L.length;

    const users = scope();

    return kp([
      ['Open leads', open.length],
      ['Follow-ups due', due.length],
      ['Won', L.filter(won).length],
      ['Conversion', total ? Math.round(L.filter(won).length / total * 100) + '%' : '0%'],
      ['Open pipeline value', inr(open.reduce((a, l) => a + l.value, 0))],
      ['My calls today', calls + ' / ' + (me().target || 15)]
    ]) +
    `<div class="g3"><div class="c"><b>Pipeline</b>${
      bars(cnt(L, l => l.status), total) || '<small>No leads yet.</small>'
    }</div></div>` +
    '<h2>Follow-ups due</h2>' +
    tbl(['Company', 'Owner', 'Follow-up', 'Status', ''],
      due.slice(0, 15).map(l => [
        `<b>${E(l.company)}</b><small>${E(l.contact || '')} ${
          l.mobile ? '· <a href="tel:' + E(l.mobile) + '">' + E(l.mobile) + '</a>' : ''}</small>`,
        E(nm(l.owner_id)),
        `<span style="${l.next_fu < t ? 'color:var(--r)' : ''}">${E(l.next_fu)}</span>`,
        tag(l.status),
        btn('Open', 'editLead', l.id, 'p')
      ]),
      'Nothing due. You are up to date.') +
    (users.length > 1 ? '<h2>Team performance (last 7 days)</h2>' + performanceTable(users) : '');
  };

  const leadForm = () => {
    if (LEAD_EDIT === null) {
      return `<div class="bar" style="margin-bottom:12px">${btn('Add lead', 'leadForm', "'new'", 'p')}</div>`;
    }

    const l = LEAD_EDIT === 'new' ? {} : (D.leads.find(x => x.id === LEAD_EDIT) || {});
    const users = scope().map(u => [u.id, u.name]);

    return `<div class="c" style="margin-bottom:14px">
      <b>${l.id ? 'Edit lead' : 'Add lead'}</b>
      <form class="fm" style="margin-top:8px" onsubmit="return sub(event,'saveLead')">
        <input type="hidden" name="id" value="${l.id || ''}">
        ${fld('company', 'Company *', l.company, 'text', 'required maxlength="150"')}
        ${fld('contact', 'Contact person', l.contact)}
        ${fld('mobile', 'Mobile', l.mobile, 'tel')}
        ${fld('industry', 'Industry', l.industry)}
        ${fld('pickup', 'Pickup location', l.pickup)}
        ${fld('delivery', 'Delivery location', l.delivery)}
        <label>Vehicle needed<select name="vehicle"><option value="">— not specified —</option>${catOptions(l.vehicle)}</select></label>
        ${fld('cargo', 'Cargo', l.cargo)}
        ${sel('freq', 'Frequency', FREQ, l.freq, '— not specified —')}
        ${sel('source', 'Source', SRC, l.source, '— not specified —')}
        ${sel('status', 'Status', STAT, l.status || 'New Lead')}
        ${fld('next_fu', 'Next follow-up', l.next_fu, 'date')}
        ${fld('value', 'Estimated value (₹)', l.value || 0, 'number', 'min="0" step="1"')}
        ${canAssign() ? sel('owner_id', 'Assigned to', users, l.owner_id || me().id) : ''}
        <label style="grid-column:1/-1">Remarks<textarea name="remarks" rows="2">${E(l.remarks || '')}</textarea></label>
        <div><button class="b p">Save lead</button>${btn('Cancel', 'leadCancel', '')}</div>
      </form></div>`;
  };

  const leads = () => {
    const rows = visibleLeads();
    const t = today();
    const users = scope();

    const filter = `<form class="fm" style="margin-bottom:12px" onsubmit="return sub(event,'setFilter')">
      <label>Search<input name="q" value="${E(LF.q)}" placeholder="Company, route, mobile"></label>
      ${sel('st', 'Status', STAT, LF.st, 'All statuses')}
      ${users.length > 1 ? sel('owner', 'Owner', users.map(u => [u.id, u.name]), LF.owner, 'Everyone') : ''}
      <div><button class="b p">Apply</button>${btn('Clear', 'clearFilter', '')}${
        canAssign() ? btn('Export CSV', 'exportLeads', '') : ''}</div></form>`;

    return leadForm() + filter + tbl(
      ['Lead', 'Route / cargo', 'Status', 'Owner', 'Follow-up', 'Value', ''],
      rows.slice(0, LIMIT).map(l => [
        `<b>${E(l.company)}</b><small>${E(l.contact || '')} ${
          l.mobile ? '· <a href="tel:' + E(l.mobile) + '">' + E(l.mobile) + '</a>' : ''}</small>`,
        `${E(l.pickup || '-')} → ${E(l.delivery || '-')}<small>${E(l.vehicle || '')} ${E(l.cargo || '')}</small>`,
        `<select aria-label="Status" onchange="act('setStatus',${l.id},this.value)">${opt(STAT, l.status)}</select>`,
        E(nm(l.owner_id)),
        `<input type="date" aria-label="Follow-up date" value="${E(l.next_fu || '')}"
           style="${isOpen(l) && l.next_fu && l.next_fu < t ? 'border-color:var(--r)' : ''}"
           onchange="act('setFollowUp',${l.id},this.value)">`,
        inr(l.value),
        btn('Edit', 'editLead', l.id) + (isMgr() ? btn('Delete', 'delLead', l.id, 'x') : '')
      ]),
      'No leads match. Add your first lead.') +
      (rows.length > LIMIT
        ? `<small>Showing the first ${LIMIT} of ${rows.length} leads. Use the filters to narrow down.</small>` : '');
  };

  const tasks = () => {
    const users = scope().map(u => [u.id, u.name]);
    const t = today();

    return (canAssign()
      ? `<div class="c" style="margin-bottom:14px"><b>Assign a task</b>
          <form class="fm" style="margin-top:8px" onsubmit="return sub(event,'saveTask')">
            ${fld('title', 'Task *', '', 'text', 'required maxlength="200"')}
            ${sel('user_id', 'Assign to', users, me().id)}
            ${fld('due', 'Due date', '', 'date')}
            <button class="b p">Assign</button>
          </form></div>` : '') +
      tbl(['Task', 'Assigned to', 'Due', 'Status', ''],
        D.tasks.map(x => [
          E(x.title), E(nm(x.user_id)),
          `<span style="${x.status !== 'Done' && x.due && x.due < t ? 'color:var(--r)' : ''}">${E(x.due || '-')}</span>`,
          `<select aria-label="Task status" onchange="act('setTask',${x.id},this.value)">${opt(TASK_STATUS, x.status)}</select>`,
          canAssign() ? btn('Delete', 'delTask', x.id, 'x') : ''
        ]),
        'No tasks yet.');
  };

  const log = () => {
    const mine = D.logs.find(x => x.user_id === me().id && x.date === today());

    return `<div class="c" style="margin-bottom:14px"><b>Today's log</b>
      <small>Saving again for the same date replaces your entry.</small>
      <form class="fm" style="margin-top:8px" onsubmit="return sub(event,'saveLog')">
        ${fld('date', 'Date', today(), 'date', 'max="' + today() + '" required')}
        ${fld('calls', 'Calls made', mine ? mine.calls : 0, 'number', 'min="0" max="1000" required')}
        ${fld('added', 'Leads added', mine ? mine.added : 0, 'number', 'min="0" max="1000" required')}
        <label style="grid-column:1/-1">Notes<textarea name="notes" rows="2">${E(mine ? mine.notes : '')}</textarea></label>
        <button class="b p">Save log</button>
      </form></div>` +
      tbl(['Date', 'Name', 'Calls', 'Leads added', 'Notes'],
        D.logs.slice(0, 300).map(x => [E(x.date), E(nm(x.user_id)), x.calls, x.added, E(x.notes || '')]),
        'No log entries yet.');
  };

  const team = () => {
    const users = D.team.filter(u => u.role !== 'admin' || isMgr());
    const shown = isMgr() ? users : scope();
    const leaders = D.team.filter(u => u.active && ['team_lead', 'manager', 'admin'].includes(u.role));
    const reports = D.team.filter(u => u.active && ['team_lead', 'tele_caller', 'intern'].includes(u.role));

    return (isMgr()
      ? `<div class="c" style="margin-bottom:14px"><b>Reporting lines</b>
          <small>Team leads see their own team's leads, tasks and logs. Create logins in the CRM (Admin > Team).</small>
          <form class="fm" style="margin-top:8px" onsubmit="return sub(event,'setReportsTo')">
            ${sel('user', 'Team member', reports.map(u => [u.id, u.name + ' (' + ROLE_LABEL[u.role] + ')']), '')}
            ${sel('lead', 'Reports to', leaders.map(u => [u.id, u.name + ' (' + ROLE_LABEL[u.role] + ')']), '', '— no one —')}
            <button class="b p">Save</button>
          </form></div>` : '') +
      performanceTable(shown.filter(u => u.active));
  };

  const ALL = { ov: { t: 'Overview', v: dash }, leads: { t: 'Leads', v: leads },
    tasks: { t: 'Tasks', v: tasks }, log: { t: 'Daily Log', v: log }, team: { t: 'Team', v: team } };

  return {
    STAT, perf, scope, isMgr, isLead, nm,
    pages: keys => Object.fromEntries(keys.map(k => [k, ALL[k]]))
  };
})();
