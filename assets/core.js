
/* =========================================================
   DAILY HAULAGE — SHARED SUPABASE DASHBOARD CORE
   Uses the existing CRM Supabase project and config.js.
   ========================================================= */

const $ = s => document.querySelector(s);
const H = {};

let D = {
  req: [],
  veh: [],
  sub: [],
  inv: [],
  tk: [],
  docs: [],
  rentals: [],
  locations: []
};

let sb = null;
let CURRENT_USER = null;
let CURRENT_PROFILE = null;
let PROFILE_BY_ID = new Map();
let REFRESHING = false;
let CHANNEL = null;
let NEXT_ID = 1;
let TK = null;

let CATS = [];
let RATES = {};
let PLANS = [];

const GST = 18;
const gst = f => Math.round(Number(f || 0) * GST) / 100;
const tot = f => Number(f || 0) + gst(f);
const today = () => new Date().toISOString().slice(0, 10);
const inr = n => '₹' + Number(n || 0).toLocaleString('en-IN');

const BANK = [
  ['Account name', 'Daily Haulage'],
  ['Bank', 'Contact Daily Haulage'],
  ['Account number', 'Not configured'],
  ['IFSC', 'Not configured'],
  ['UPI ID', 'Not configured']
];

const DOCS = ['RC', 'Permit', 'Fitness', 'Insurance'];

const E = s => String(s ?? '').replace(/[&<>"]/g, c => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;'
}[c]));

const fr = (a, i) =>
  (a || []).find(x => String(x.id) === String(i));

const nid = () => NEXT_ID++;

const save = () => {
  // Supabase is the source of truth.
};

const activeSub = client =>
  D.sub.find(s => s.st === 'Active');

const bd = s =>
  `<span class="tag ${
    /Cancel|Reject|Inactive|Open/.test(s) ? 'r' :
    /Deliver|Active|Available|Verified|Paid|Approved|Accept|Confirm|Assigned|Resolved/.test(s) ? 'g' : ''
  }">${E(s)}</span>`;

const tbl = (headers, rows, empty = 'Nothing here yet.') =>
  `<div class="w"><table>
    <tr>${headers.map(x => `<th>${x}</th>`).join('')}</tr>
    ${rows.length
      ? rows.map(row =>
          `<tr>${row.map(cell => `<td>${cell ?? ''}</td>`).join('')}</tr>`
        ).join('')
      : `<tr><td colspan="${headers.length}" class="empty">${empty}</td></tr>`
    }
  </table></div>`;

const kp = items =>
  `<div class="k">${items.map(([label, value]) =>
    `<div><b>${value}</b><span>${label}</span></div>`
  ).join('')}</div>`;

const opt = (items, selected) =>
  items.map(x =>
    `<option ${x === selected ? 'selected' : ''}>${E(x)}</option>`
  ).join('');

const inp = (key, label, type = 'text', extra = '') =>
  `<label>${label}<input name="${key}" type="${type}" ${extra}></label>`;

const btn = (label, name, args, css = '') =>
  `<button class="b ${css}" onclick="act('${name}',${args})">${label}</button>`;

const cnt = (items, fn) =>
  items.reduce((out, item) => {
    const key = fn(item);
    out[key] = (out[key] || 0) + 1;
    return out;
  }, {});

const bars = (object, total) =>
  Object.entries(object).map(([key, value]) =>
    `<div class="row"><span>${E(key)}</span>
    <i style="width:${value / Math.max(1, total) * 60}%"></i>
    <b>${value}</b></div>`
  ).join('');

function toast(message) {
  const element = $('#toast');
  if (!element) return;

  element.textContent = message;
  element.className = 's';

  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => element.className = '', 3000);
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const existing = [...document.scripts].find(s => s.src.includes(src));

    if (existing) {
      resolve();
      return;
    }

    const script = document.createElement('script');
    script.src = src;
    script.onload = resolve;
    script.onerror = () =>
      reject(new Error('Unable to load ' + src));

    document.head.appendChild(script);
  });
}

async function initializeSupabase() {
  if (!window.supabase) {
    await loadScript(
      'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4'
    );
  }

  if (!window.CRM_CONFIG) {
    await loadScript('config.js');
  }

  const config = window.CRM_CONFIG;

  if (!config?.SUPABASE_URL || !config?.SUPABASE_ANON_KEY) {
    throw new Error(
      'Supabase configuration is missing. Check config.js.'
    );
  }

  sb = window.supabase.createClient(
    config.SUPABASE_URL,
    config.SUPABASE_ANON_KEY,
    {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    }
  );

  return sb;
}

async function authenticate(expectedRole) {
  const { data, error } = await sb.auth.getUser();

  if (error || !data?.user) {
    location.replace('index.html');
    throw new Error('Please sign in to access this dashboard.');
  }

  CURRENT_USER = data.user;

  const { data: profile, error: profileError } = await sb
    .from('profiles')
    .select('id,email,name,role,phone,active,company')
    .eq('id', CURRENT_USER.id)
    .single();

  if (profileError || !profile || !profile.active) {
    await sb.auth.signOut();
    location.replace('index.html');

    throw new Error(
      'Your CRM profile is unavailable or inactive.'
    );
  }

  CURRENT_PROFILE = profile;

  const roles = {
    'Client': ['client'],
    'Fleet Partner': ['partner'],
    'Admin': ['admin'],
    'Operations': ['ops'],
    'Admin / Operations': ['admin', 'ops']
  };

  const allowed = roles[expectedRole] || [];

  if (!allowed.includes(profile.role)) {
    await sb.auth.signOut();
    location.replace('index.html');

    throw new Error(
      'Your account cannot access this dashboard.'
    );
  }

  return profile;
}

/* =========================================================
   PROFILE NAME MAPPING
   ========================================================= */

function profileDisplayName(userId, fallback = '') {
  const profile = userId
    ? PROFILE_BY_ID.get(userId)
    : null;

  if (profile) {
    return profile.company ||
      profile.name ||
      profile.email ||
      fallback ||
      'Unknown User';
  }

  if (userId && CURRENT_USER?.id === userId && CURRENT_PROFILE) {
    return CURRENT_PROFILE.company ||
      CURRENT_PROFILE.name ||
      CURRENT_PROFILE.email ||
      fallback ||
      'Unknown User';
  }

  return fallback || 'Unknown User';
}

/* =========================================================
   DATABASE ROW NORMALIZATION
   ========================================================= */

function normalizeRequest(row, latestLocation) {
  return {
    id: row.id,
    client_id: row.client_id,
    client: profileDisplayName(
      row.client_id,
      'Unknown Client'
    ),
    from: row.pickup,
    to: row.delivery,
    cat: row.category,
    cargo: row.cargo,
    date: row.ship_date,
    st: row.status,
    amt: Number(row.quote_amount || 0),
    veh: row.vehicle_id,
    km: Number(row.km || 0),
    pod_path: row.pod_path,
    loc: latestLocation || null
  };
}

function normalizeVehicle(row, documents = []) {
  const vehicleDocs = {};

  documents.forEach(doc => {
    vehicleDocs[doc.doc_type] =
      doc.status === 'Approved' ||
      doc.status === 'Verified';
  });

  const ownerProfile = PROFILE_BY_ID.get(row.owner_id);

  return {
    id: row.id,
    owner_id: row.owner_id,
    owner: ownerProfile
      ? (
          ownerProfile.company ||
          ownerProfile.name ||
          ownerProfile.email ||
          ''
        )
      : 'Unknown Partner',
    reg: row.reg,
    cat: row.category,
    cap: row.capacity,
    model: row.model,
    drv: row.driver_option,
    st: row.status,
    rent: Number(row.monthly_rent || 0),
    rpaid: 0,
    docs: vehicleDocs
  };
}

function normalizeSubscription(row) {
  return {
    id: row.id,
    client_id: row.client_id,
    client: profileDisplayName(
      row.client_id,
      'Unknown Client'
    ),
    plan: row.plan,
    km: Number(row.km_pool || 0),
    used: Number(row.km_used || 0),
    fee: Number(row.fee || 0),
    gst_rate: Number(row.gst_rate || 18),
    st: row.status,
    txn: row.txn_number,
    paidOn: row.payment_date,
    shot: row.proof_path,
    why: row.reject_reason,
    start: row.start_date,
    end: row.end_date,
    note: row.note
  };
}

function normalizeInvoice(row) {
  return {
    id: row.id,
    client_id: row.client_id,
    client: profileDisplayName(
      row.client_id,
      'Unknown Client'
    ),
    ref: row.request_id
      ? 'Request #' + row.request_id
      : 'Subscription #' + (row.subscription_id || row.id),
    type: row.type,
    amt: Number(row.amount || 0),
    gst: Number(row.gst_amount || 0),
    total: Number(row.total || 0),
    st: row.status
  };
}

function normalizeTicket(row) {
  return {
    id: row.id,
    user_id: row.user_id,
    who: profileDisplayName(
      row.user_id,
      'Unknown User'
    ),
    subject: row.subject,
    msg: row.message,
    st: row.status,
    re: row.reply
  };
}

/* =========================================================
   SUPABASE DATA LOADING
   ========================================================= */

async function getRows(table, query) {
  const result = await query;

  if (result.error) {
    console.error(
      'Supabase query error:',
      table,
      result.error
    );

    throw new Error(
      'Could not load ' + table + ': ' +
      result.error.message
    );
  }

  return result.data || [];
}

async function loadReferenceData() {
  const [categories, plans] = await Promise.all([
    getRows(
      'vehicle_categories',
      sb.from('vehicle_categories')
        .select('*')
        .order('sort')
    ),

    getRows(
      'plans',
      sb.from('plans')
        .select('*')
        .order('sort')
    )
  ]);

  CATS = categories.map(x => x.name);

  RATES = Object.fromEntries(
    categories.map(x => [
      x.name,
      Number(x.rate_per_km || 0)
    ])
  );

  PLANS = plans.map(x => ({
    n: x.name,
    km: Number(x.km_pool || 0),
    fee: Number(x.monthly_fee || 0),
    who: x.suitable_for || ''
  }));
}

async function loadDashboardData() {
  if (REFRESHING) return;

  REFRESHING = true;

  try {
    const role = CURRENT_PROFILE.role;
    const uid = CURRENT_USER.id;

    let requests = [];
    let vehicles = [];
    let subscriptions = [];
    let invoices = [];
    let tickets = [];
    let documents = [];
    let rentals = [];
    let locations = [];

    /* CLIENT DATA */

    if (role === 'client') {
      [
        requests,
        subscriptions,
        invoices,
        tickets
      ] = await Promise.all([
        getRows(
          'requests',
          sb.from('requests')
            .select('*')
            .eq('client_id', uid)
            .order('created_at', { ascending: false })
        ),

        getRows(
          'subscriptions',
          sb.from('subscriptions')
            .select('*')
            .eq('client_id', uid)
            .order('created_at', { ascending: false })
        ),

        getRows(
          'invoices',
          sb.from('invoices')
            .select('*')
            .eq('client_id', uid)
            .order('issued_at', { ascending: false })
        ),

        getRows(
          'tickets',
          sb.from('tickets')
            .select('*')
            .eq('user_id', uid)
            .order('created_at', { ascending: false })
        )
      ]);

    /* PARTNER DATA */

    } else if (role === 'partner') {
      vehicles = await getRows(
        'vehicles',
        sb.from('vehicles')
          .select('*')
          .eq('owner_id', uid)
          .order('created_at', { ascending: false })
      );

      const vehicleIds = vehicles.map(v => v.id);

      if (vehicleIds.length) {
        [
          requests,
          documents,
          rentals
        ] = await Promise.all([
          getRows(
            'requests',
            sb.from('requests')
              .select('*')
              .in('vehicle_id', vehicleIds)
              .order('created_at', { ascending: false })
          ),

          getRows(
            'vehicle_documents',
            sb.from('vehicle_documents')
              .select('*')
              .in('vehicle_id', vehicleIds)
          ),

          getRows(
            'rental_payments',
            sb.from('rental_payments')
              .select('*')
              .in('vehicle_id', vehicleIds)
              .order('period', { ascending: false })
          )
        ]);
      }

      /* FIX: LOAD THIS PARTNER'S OWN SUPPORT TICKETS */
      tickets = await getRows(
        'tickets',
        sb.from('tickets')
          .select('*')
          .eq('user_id', uid)
          .order('created_at', { ascending: false })
      );

    /* ADMIN AND OPERATIONS DATA */

    } else if (role === 'admin' || role === 'ops') {
      [
        requests,
        vehicles,
        subscriptions,
        invoices,
        tickets,
        documents,
        rentals
      ] = await Promise.all([
        getRows(
          'requests',
          sb.from('requests')
            .select('*')
            .order('created_at', { ascending: false })
        ),

        getRows(
          'vehicles',
          sb.from('vehicles')
            .select('*')
            .order('created_at', { ascending: false })
        ),

        getRows(
          'subscriptions',
          sb.from('subscriptions')
            .select('*')
            .order('created_at', { ascending: false })
        ),

        getRows(
          'invoices',
          sb.from('invoices')
            .select('*')
            .order('issued_at', { ascending: false })
        ),

        getRows(
          'tickets',
          sb.from('tickets')
            .select('*')
            .order('created_at', { ascending: false })
        ),

        getRows(
          'vehicle_documents',
          sb.from('vehicle_documents').select('*')
        ),

        getRows(
          'rental_payments',
          sb.from('rental_payments')
            .select('*')
            .order('period', { ascending: false })
        )
      ]);

      const { data: profiles, error: profilesError } =
        await sb.from('profiles')
          .select('id,email,name,company');

      if (profilesError) {
        console.warn(
          'Could not load CRM profiles:',
          profilesError.message
        );

        PROFILE_BY_ID = new Map();
      } else {
        PROFILE_BY_ID = new Map(
          (profiles || []).map(profile => [
            profile.id,
            profile
          ])
        );
      }
    }

    /* REQUEST LOCATION DATA */

    const requestIds = requests.map(r => r.id);

    if (requestIds.length) {
      locations = await getRows(
        'trip_locations',
        sb.from('trip_locations')
          .select('*')
          .in('request_id', requestIds)
          .order('recorded_at', { ascending: false })
      );
    }

    const latestLocations = new Map();

    locations.forEach(location => {
      if (!latestLocations.has(location.request_id)) {
        latestLocations.set(location.request_id, {
          lat: location.lat,
          lng: location.lng,
          t: new Date(location.recorded_at).getTime()
        });
      }
    });

    /* NORMALIZE DATA */

    D.req = requests.map(r =>
      normalizeRequest(
        r,
        latestLocations.get(r.id)
      )
    );

    D.veh = vehicles.map(v =>
      normalizeVehicle(
        v,
        documents.filter(d => d.vehicle_id === v.id)
      )
    );

    D.sub = subscriptions.map(normalizeSubscription);
    D.inv = invoices.map(normalizeInvoice);
    D.tk = tickets.map(normalizeTicket);

    D.docs = documents;
    D.rentals = rentals;
    D.locations = locations;

    NEXT_ID = Math.max(
      1,
      ...D.req.map(x => Number(x.id) + 1),
      ...D.veh.map(x => Number(x.id) + 1),
      ...D.sub.map(x => Number(x.id) + 1)
    );

  } finally {
    REFRESHING = false;
  }
}

async function refreshDashboard() {
  await loadDashboardData();

  if (typeof window.R === 'function') {
    window.R();
  }
}

/* =========================================================
   REALTIME UPDATES
   ========================================================= */

function subscribeRealtime() {
  if (CHANNEL) {
    sb.removeChannel(CHANNEL);
  }

  CHANNEL = sb
    .channel('daily-haulage-dashboard-' + CURRENT_USER.id)

    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'requests'
    }, refreshDashboard)

    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'vehicles'
    }, refreshDashboard)

    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'subscriptions'
    }, refreshDashboard)

    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'trip_locations'
    }, refreshDashboard)

    /* SUPPORT TICKET REALTIME REFRESH */
    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'tickets'
    }, refreshDashboard)

    .subscribe();
}

/* =========================================================
   RPC AND PRIVATE STORAGE
   ========================================================= */

async function callRpc(name, args = {}) {
  const { data, error } = await sb.rpc(name, args);

  if (error) {
    throw new Error(error.message);
  }

  return data;
}

async function uploadPrivate(bucket, path, file) {
  if (!file) {
    throw new Error('Please choose a file.');
  }

  const safeName = file.name.replace(
    /[^a-zA-Z0-9._-]/g,
    '_'
  );

  const fullPath =
    path.replace(/\/+$/, '') +
    '/' +
    Date.now() +
    '-' +
    safeName;

  const { data, error } = await sb.storage
    .from(bucket)
    .upload(fullPath, file, {
      cacheControl: '3600',
      upsert: false
    });

  if (error) {
    throw new Error(error.message);
  }

  return data.path;
}

async function signedFileUrl(bucket, path) {
  const { data, error } = await sb.storage
    .from(bucket)
    .createSignedUrl(path, 300);

  if (error) {
    throw new Error(error.message);
  }

  return data.signedUrl;
}

async function signOut() {
  if (CHANNEL) {
    await sb.removeChannel(CHANNEL);
  }

  await sb.auth.signOut();
  location.replace('index.html');
}

/* =========================================================
   TRACKING DISPLAY
   ========================================================= */

function locHtml(request) {
  if (!request?.loc) {
    return '<small>Waiting for the driver to share the GPS location.</small>';
  }

  const { lat, lng, t } = request.loc;

  return `<iframe title="Live map"
    style="width:100%;height:240px;border:1px solid var(--ln);border-radius:8px"
    src="https://www.openstreetmap.org/export/embed.html?bbox=${lng - 0.05}%2C${lat - 0.05}%2C${lng + 0.05}%2C${lat + 0.05}&layer=mapnik&marker=${lat}%2C${lng}">
    </iframe>
    <small>${lat.toFixed(5)}, ${lng.toFixed(5)} · updated ${new Date(t).toLocaleTimeString()}
    · <a href="https://www.google.com/maps?q=${lat},${lng}" target="_blank" rel="noopener">Open in Google Maps</a></small>`;
}

const trkPanel = () => {
  const request = fr(D.req, TK);

  return request
    ? `<div class="c" style="margin-bottom:14px">
        <b>Live tracking · Request #${TK}</b>${locHtml(request)}
       </div>`
    : '';
};

H.trk = id => {
  TK = String(TK) === String(id) ? null : id;
};

function img(file, callback) {
  if (!file) {
    return toast('Please choose a file.');
  }

  callback(file);
}

/* =========================================================
   GLOBAL ACTION HANDLERS
   ========================================================= */

window.act = async (name, ...args) => {
  try {
    const handler = H[name];

    if (!handler) {
      throw new Error('Action not available: ' + name);
    }

    const result = await handler(...args);

    if (typeof window.R === 'function') {
      window.R();
    }

    if (result) {
      toast(result);
    }

  } catch (error) {
    console.error(error);
    toast(error.message || 'Action failed.');
  }
};

window.sub = async (event, name) => {
  event.preventDefault();

  try {
    const formData = Object.fromEntries(
      new FormData(event.target)
    );

    const handler = H[name];

    if (!handler) {
      throw new Error(
        'Form action not available: ' + name
      );
    }

    const result = await handler(formData);

    event.target.reset();

    if (typeof window.R === 'function') {
      window.R();
    }

    toast(result || 'Saved successfully.');

  } catch (error) {
    console.error(error);
    toast(error.message || 'Unable to submit.');
  }

  return false;
};

window.reset = () => {
  toast('Demo reset is disabled. Supabase records are protected.');
};

/* =========================================================
   PUBLIC DASHBOARD API
   ========================================================= */

window.DH = {
  get supabase() {
    return sb;
  },

  get user() {
    return CURRENT_USER;
  },

  get profile() {
    return CURRENT_PROFILE;
  },

  refresh: refreshDashboard,
  rpc: callRpc,
  upload: uploadPrivate,
  signedUrl: signedFileUrl,
  signOut,
  getRows,

  get data() {
    return D;
  }
};

/* =========================================================
   DASHBOARD INITIALIZATION
   ========================================================= */

async function App(config) {
  try {
    const main = $('#m');

    if (main) {
      main.innerHTML =
        '<div class="c">Connecting to Daily Haulage CRM...</div>';
    }

    await initializeSupabase();

    const profile = await authenticate(config.role);

    await loadReferenceData();
    await loadDashboardData();

    const displayName =
      profile.company ||
      profile.name ||
      profile.email;

    config.who = displayName;

    let page = location.hash.slice(1);
    const pages = config.pages;

    window.R = () => {
      if (!pages[page]) {
        page = Object.keys(pages)[0];
      }

      $('#nav').innerHTML = Object.keys(pages).map(key =>
        `<a href="#${key}" class="${key === page ? 'on' : ''}">${pages[key].t}</a>`
      ).join('');

      $('#m').innerHTML =
        `<h1>${pages[page].t}</h1>` +
        pages[page].v();
    };

    /* SHARED SUPPORT FORM */

    const support = () =>
      `<div class="c">
        <form class="fm" onsubmit="return sub(event,'tk')">
          ${inp('subject', 'Subject', 'text', 'required')}
          <label>Message
            <textarea name="msg" rows="2" required></textarea>
          </label>
          <button class="b p">Submit request</button>
        </form>
       </div>
       <h2>My support requests</h2>` +

      tbl(
        ['Subject', 'Message', 'Status', 'Reply'],
        D.tk.map(ticket => [
          E(ticket.subject),
          E(ticket.msg),
          bd(ticket.st),
          E(ticket.re)
        ])
      );

    pages.sup = {
      t: 'Profile and Support',

      v: () =>
        `<div class="c">
          <b>${E(displayName)}</b>
          <small>${E(profile.role)} account · ${E(profile.email || '')}</small>
          <button class="b" onclick="DH.signOut()">Sign out</button>
         </div>
         <h2>Support</h2>` +
        support()
    };

    document.title =
      'Daily Haulage · ' + config.role;

    $('#who').textContent = displayName;

    $('.role').textContent =
      config.role + ' Dashboard';

    $('#mb').onclick = () =>
      $('#side').classList.toggle('open');

    window.onhashchange = () => {
      page = location.hash.slice(1);

      $('#side').classList.remove('open');

      R();
    };

    subscribeRealtime();
    R();

  } catch (error) {
    console.error(
      'Dashboard initialization failed:',
      error
    );

    const main = $('#m');

    if (main) {
      main.innerHTML =
        `<div class="c">
          <h2>Dashboard connection failed</h2>
          <p>${E(error.message)}</p>
          <button class="b p" onclick="location.reload()">Retry</button>
          <a href="index.html">Return to login</a>
        </div>`;
    }
  }
}
