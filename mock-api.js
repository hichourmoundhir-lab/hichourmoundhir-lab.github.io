/*
 * Demo data layer for the Télésuivi Médical patient app.
 *
 * The real app talks to a Django REST API. This file answers the same
 * endpoints in the browser with clearly fictional demo data, so the app can be
 * shown without a server. Nothing here is a real measurement and no device is
 * connected: every reading is generated locally.
 */
(function () {
  'use strict';

  var PATIENT = {
    id: '5f2a1c9e-0b7d-4e3a-9a51-2c6d8b1f4e70',
    first_name: 'Yacine',
    last_name: 'Démo'
  };
  var SERVICE = {id: 1, name: 'Service de démonstration'};
  var TOKEN = 'demo-token-' + Math.random().toString(16).slice(2);
  var EXPIRY = new Date(Date.now() + 86400000).toISOString();

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function iso(ms) {
    var d = new Date(ms);
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()) +
      'T' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ':' + pad(d.getUTCSeconds()) + 'Z';
  }
  function dayKey(ms) {
    var d = new Date(ms);
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  }

  var NOW = Date.now();
  var DAY = 86400000;

  // ---- measurements -------------------------------------------------------
  // Deterministic pseudo-random walk so the charts look like a real patient.
  var LABEL = {
    manual: 'Saisie professionnelle',
    device: 'Appareil',
    import: 'Import',
    simulated: 'Données simulées · test'
  };

  var readings = [];
  var nextId = 1;
  function buildSeries(kind, source, days, step, base, spread) {
    var seed = kind === 'heart_rate' ? 7 : 13;
    for (var d = days; d >= 0; d -= step) {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      var wobble = (seed / 2147483648 - 0.5) * spread;
      var raw = base + wobble + (kind === 'spo2' ? 0 : Math.sin(d / 9) * 4);
      // Same shape as the API: six decimals, one decimal of real precision.
      var value = kind === 'spo2' ? Math.round(raw * 10) / 10 : Math.round(raw);
      var measuredAt = NOW - d * DAY - (d % 3 === 0 ? 2 * 3600000 : 5 * 3600000);
      readings.push({
        id: nextId++,
        measurement_type: kind,
        value: value.toFixed(6),
        unit: kind === 'spo2' ? '%' : 'bpm',
        measured_at: iso(measuredAt),
        received_at: iso(measuredAt + 90000),
        source: source,
        source_label: LABEL[source],
        _ms: measuredAt
      });
    }
  }
  buildSeries('heart_rate', 'manual', 88, 2, 71, 14);
  buildSeries('spo2', 'manual', 88, 2, 96.6, 3);
  buildSeries('heart_rate', 'simulated', 30, 3, 68, 8);
  buildSeries('spo2', 'simulated', 30, 3, 95.4, 2);

  // Readings captured from a real bracelet by /bracelet are kept in localStorage
  // so they survive navigation and appear as device measurements.
  try {
    var captured = JSON.parse(localStorage.getItem('telesuivi.demo.deviceReadings') || '[]');
    for (var index = 0; index < captured.length; index += 1) {
      var item = captured[index] || {};
      var ms = Date.parse(item.measured_at);
      var numeric = Number(item.value);
      if (!isFinite(ms) || !isFinite(numeric)) continue;
      if (item.measurement_type !== 'heart_rate' && item.measurement_type !== 'spo2') continue;
      readings.push({
        id: nextId++,
        measurement_type: item.measurement_type,
        value: numeric.toFixed(6),
        unit: item.measurement_type === 'spo2' ? '%' : 'bpm',
        measured_at: iso(ms),
        received_at: iso(Date.now()),
        source: 'device',
        source_label: LABEL.device,
        _ms: ms
      });
    }
  } catch (error) {}

  function publicReading(row) {
    return {
      id: row.id,
      measurement_type: row.measurement_type,
      value: row.value,
      unit: row.unit,
      measured_at: row.measured_at,
      received_at: row.received_at,
      source: row.source,
      source_label: row.source_label
    };
  }

  function inWindow(rows, from, to, kind, metric) {
    return rows.filter(function (r) {
      return (kind === 'simulated' ? r.source === 'simulated' : r.source !== 'simulated') &&
        (!metric || r.measurement_type === metric) &&
        r._ms >= from && r._ms < to;
    });
  }

  function seriesFor(q) {
    var from = Date.parse(q.get('measured_from'));
    var to = Date.parse(q.get('measured_to'));
    var kind = q.get('data_kind') || 'recorded';
    var metric = q.get('measurement_type');
    var rows = inWindow(readings, from, to, kind, metric).sort(function (a, b) { return a._ms - b._ms; });
    return {
      patient_id: PATIENT.id,
      timezone: 'UTC',
      measured_from: iso(from),
      measured_to: iso(to),
      data_kind: kind,
      measurement_type: metric,
      count: rows.length,
      limit: 2000,
      coverage: 'complete',
      aggregation: 'none',
      latest: rows.length ? publicReading(rows[rows.length - 1]) : null,
      results: rows.map(publicReading)
    };
  }

  function historyFor(q) {
    var from = Date.parse(q.get('measured_from'));
    var to = Date.parse(q.get('measured_to'));
    var kind = q.get('data_kind') || 'recorded';
    var metric = q.get('measurement_type');
    var page = parseInt(q.get('page') || '1', 10);
    var size = parseInt(q.get('page_size') || '20', 10);
    var rows = inWindow(readings, from, to, kind, metric).sort(function (a, b) { return b._ms - a._ms; });
    var start = (page - 1) * size;
    return {
      patient_id: PATIENT.id,
      timezone: 'UTC',
      measured_from: iso(from),
      measured_to: iso(to),
      data_kind: kind,
      count: rows.length,
      page: page,
      page_size: size,
      total_pages: Math.max(1, Math.ceil(rows.length / size)),
      results: rows.slice(start, start + size).map(publicReading)
    };
  }

  function latest(kind, metric) {
    var rows = readings.filter(function (r) {
      return (kind === 'simulated' ? r.source === 'simulated' : r.source !== 'simulated') && r.measurement_type === metric;
    }).sort(function (a, b) { return b._ms - a._ms; });
    if (!rows.length) return {state: 'empty', reading: null};
    var r = rows[0];
    return {
      state: 'recorded',
      reading: {
        value: r.value, unit: r.unit, measured_at: r.measured_at,
        source: r.source, source_label: r.source_label
      }
    };
  }

  // ---- appointments -------------------------------------------------------
  var appointments = [
    {
      id: 'b1f0c2d4-5a6e-4c3b-8d9f-1a2b3c4d5e60',
      patient_id: PATIENT.id,
      patient_name: PATIENT.first_name + ' ' + PATIENT.last_name,
      title: 'Consultation de suivi respiratoire',
      starts_at: iso(NOW + 5 * DAY + 9 * 3600000),
      location: 'Centre de santé · Salle 3',
      status: 'scheduled',
      version: 1,
      clinician: {name: 'Dr Amel Haddad'},
      created_at: iso(NOW - 12 * DAY),
      updated_at: iso(NOW - 12 * DAY)
    },
    {
      id: 'c2a1d3e5-6b7f-4d4c-9e0a-2b3c4d5e6f71',
      patient_id: PATIENT.id,
      patient_name: PATIENT.first_name + ' ' + PATIENT.last_name,
      title: 'Spirométrie de contrôle',
      starts_at: iso(NOW - 18 * DAY + 8 * 3600000),
      location: 'Centre de santé · Plateau technique',
      status: 'scheduled',
      version: 1,
      clinician: {name: 'Dr Amel Haddad'},
      created_at: iso(NOW - 40 * DAY),
      updated_at: iso(NOW - 40 * DAY)
    },
    {
      id: 'd3b2e4f6-7c80-4e5d-a1b2-3c4d5e6f7082',
      patient_id: PATIENT.id,
      patient_name: PATIENT.first_name + ' ' + PATIENT.last_name,
      title: 'Consultation annuelle',
      starts_at: iso(NOW - 63 * DAY + 10 * 3600000),
      location: 'Centre de santé · Salle 1',
      status: 'cancelled',
      version: 2,
      clinician: {name: 'Dr Amel Haddad'},
      created_at: iso(NOW - 90 * DAY),
      updated_at: iso(NOW - 70 * DAY)
    }
  ];

  function appointmentPage(bucket) {
    var rows = appointments.filter(function (a) {
      if (bucket === 'cancelled') return a.status === 'cancelled';
      if (a.status !== 'scheduled') return false;
      return bucket === 'past' ? Date.parse(a.starts_at) < NOW : Date.parse(a.starts_at) >= NOW;
    }).sort(function (a, b) {
      return bucket === 'past' ? Date.parse(b.starts_at) - Date.parse(a.starts_at) : Date.parse(a.starts_at) - Date.parse(b.starts_at);
    });
    return {patient_id: PATIENT.id, count: rows.length, next: null, previous: null, results: rows};
  }

  // ---- notifications ------------------------------------------------------
  var notifications = [
    {
      id: 'e4c3f5a7-8d91-4f6e-b2c3-4d5e6f708193',
      category: 'health',
      title: 'Saturation en oxygène sous le seuil habituel',
      body: 'Une mesure de SpO₂ enregistrée à 94 % a été relevée. Votre équipe de soins peut la consulter dans votre dossier.',
      published_at: iso(NOW - 2 * DAY),
      read_at: null,
      is_simulated: false,
      measurement: {id: 12, metric: 'spo2', measured_at: iso(NOW - 2 * DAY - 3600000), data_kind: 'recorded'}
    },
    {
      id: 'f5d4a6b8-9ea2-4a70-c3d4-5e6f70819204',
      category: 'reminder',
      title: 'Rendez-vous dans 5 jours',
      body: 'Consultation de suivi respiratoire au centre de santé, salle 3.',
      published_at: iso(NOW - 1 * DAY),
      read_at: iso(NOW - 1 * DAY + 3600000),
      is_simulated: false,
      measurement: null
    },
    {
      id: 'a6e5b7c9-0fb3-4b81-d4e5-6f7081920315',
      category: 'message',
      title: 'Message de votre équipe de soins',
      body: 'Pensez à relever votre saturation le matin, avant le petit-déjeuner, pendant les deux prochaines semaines.',
      published_at: iso(NOW - 4 * DAY),
      read_at: iso(NOW - 4 * DAY + 7200000),
      is_simulated: false,
      measurement: null
    }
  ];

  function unreadCount() {
    return notifications.filter(function (n) { return n.read_at === null; }).length;
  }

  function notificationPage(q) {
    var category = q.get('category') || 'all';
    var page = parseInt(q.get('page') || '1', 10);
    var size = parseInt(q.get('page_size') || '20', 10);
    var rows = notifications.filter(function (n) { return category === 'all' || n.category === category; })
      .sort(function (a, b) { return Date.parse(b.published_at) - Date.parse(a.published_at); });
    var start = (page - 1) * size;
    return {
      patient_id: PATIENT.id,
      unread_count: unreadCount(),
      category: category,
      count: rows.length,
      page: page,
      page_size: size,
      total_pages: Math.max(1, Math.ceil(rows.length / size)),
      results: rows.slice(start, start + size)
    };
  }

  // ---- medical record -----------------------------------------------------
  var ASSESSMENT_ID = 42;
  var assessment = {
    id: ASSESSMENT_ID,
    assessed_on: dayKey(NOW - 20 * DAY),
    updated_at: iso(NOW - 19 * DAY),
    diagnosed_on: dayKey(NOW - 900 * DAY),
    responsible_doctor: {name: 'Dr Amel Haddad'},
    classification: 'BPCO · stade 2 (GOLD II)',
    smoking_status: 'Ancien fumeur · arrêt en 2021',
    has_diabetes: false,
    has_hypertension: true,
    has_hypercapnia: null,
    has_cardiac_history: false,
    legacy_manual_bmi: null,
    current_measurement: {
      id: 501,
      assessment_id: ASSESSMENT_ID,
      measured_at: iso(NOW - 20 * DAY),
      weight_kg: '78.40',
      height_cm: '176.00',
      calculated_bmi: '25.31',
      created_at: iso(NOW - 20 * DAY)
    },
    relationship_warnings: [],
    treatment_recording_status: 'reviewed',
    treatments: ['LABA', 'LAMA'],
    respiratory_icu_history: 'no',
    pneumology_history: 'yes',
    hospitalizations: [{id: 1, kind: 'pneumology', occurred_on: dayKey(NOW - 400 * DAY), date_unknown: false}],
    exacerbations: [
      {id: 1, occurred_on: dayKey(NOW - 120 * DAY)},
      {id: 2, occurred_on: dayKey(NOW - 300 * DAY)}
    ]
  };

  var assessmentHistory = [
    {id: ASSESSMENT_ID, assessed_on: assessment.assessed_on, created_at: iso(NOW - 20 * DAY)},
    {id: 31, assessed_on: dayKey(NOW - 140 * DAY), created_at: iso(NOW - 140 * DAY)},
    {id: 24, assessed_on: dayKey(NOW - 260 * DAY), created_at: iso(NOW - 260 * DAY)}
  ];

  // ---- helpers ------------------------------------------------------------
  function json(status, body) {
    return {
      ok: status >= 200 && status < 300,
      status: status,
      json: function () { return Promise.resolve(body); },
      text: function () { return Promise.resolve(JSON.stringify(body)); }
    };
  }

  function handle(url, method) {
    var path = url.pathname.replace(/\/+$/, '') + '/';
    var q = url.searchParams;

    if (path === '/api/v1/mobile/auth/login/' && method === 'POST') {
      return json(200, {token: TOKEN, expiry: EXPIRY});
    }
    if (path === '/api/v1/mobile/auth/logout/') return json(204, null);
    if (path === '/api/v1/mobile/auth/password-reset/') return json(200, {detail: 'ok'});

    if (path === '/api/v1/patient/me/') {
      return json(200, {id: PATIENT.id, first_name: PATIENT.first_name, last_name: PATIENT.last_name});
    }
    if (path === '/api/v1/patient/home/') {
      return json(200, {
        patient: {id: PATIENT.id, first_name: PATIENT.first_name, last_name: PATIENT.last_name},
        measurements: {
          heart_rate: latest('recorded', 'heart_rate'),
          spo2: latest('recorded', 'spo2'),
          respiratory_rate: {state: 'unsupported', reading: null}
        },
        simulated_measurements: {
          heart_rate: latest('simulated', 'heart_rate'),
          spo2: latest('simulated', 'spo2')
        },
        followup: {state: 'unsupported'},
        synchronization: {state: 'unsupported', last_at: null},
        appointments: {state: 'available', next: appointmentPage('upcoming').results[0] || null},
        activity: {state: 'unsupported', items: []},
        notifications: {state: 'unsupported', unread_count: null}
      });
    }
    if (path === '/api/v1/patient/profile/') {
      return json(200, {
        id: PATIENT.id,
        first_name: PATIENT.first_name,
        last_name: PATIENT.last_name,
        date_of_birth: dayKey(NOW - 61 * 365 * DAY),
        sex: 'M',
        phone_number: '+213 550 00 00 00',
        second_phone_number: '',
        email: 'patient.demo@example.invalid',
        address: '12 rue des Oliviers',
        commune: 'Bab Ezzouar',
        wilaya: 'Alger',
        spss_code: 'DEMO-0001',
        service: SERVICE,
        editable_fields: ['phone_number', 'second_phone_number', 'address', 'commune', 'wilaya']
      });
    }
    if (path === '/api/v1/patient/medical-record/') {
      var selected = q.get('assessment_id');
      var record = assessment;
      if (selected !== null && String(ASSESSMENT_ID) !== selected) record = null;
      return json(200, {
        patient: {id: PATIENT.id, first_name: PATIENT.first_name, last_name: PATIENT.last_name, spss_code: 'DEMO-0001'},
        selection: selected === null ? 'latest_recorded' : 'explicit',
        assessment: record
      });
    }
    if (path === '/api/v1/patient/medical-record/assessments/') {
      var page = parseInt(q.get('page') || '1', 10);
      var size = parseInt(q.get('page_size') || '20', 10);
      var start = (page - 1) * size;
      return json(200, {
        patient_id: PATIENT.id,
        count: assessmentHistory.length,
        page: page,
        page_size: size,
        total_pages: Math.max(1, Math.ceil(assessmentHistory.length / size)),
        results: assessmentHistory.slice(start, start + size)
      });
    }
    if (path === '/api/v1/patient/measurements/series/') return json(200, seriesFor(q));
    if (path === '/api/v1/patient/measurements/') return json(200, historyFor(q));
    if (path === '/api/v1/patient/notifications/') return json(200, notificationPage(q));
    if (path === '/api/v1/patient/notifications/unread-count/') {
      return json(200, {patient_id: PATIENT.id, unread_count: unreadCount()});
    }
    if (path === '/api/v1/patient/notifications/read-all/') {
      var updated = 0;
      notifications.forEach(function (n) { if (n.read_at === null) { n.read_at = iso(Date.now()); updated++; } });
      return json(200, {patient_id: PATIENT.id, unread_count: 0, read_at: iso(Date.now()), updated: updated});
    }
    var notificationMatch = path.match(/^\/api\/v1\/patient\/notifications\/([^/]+)\/(read\/)?$/);
    if (notificationMatch) {
      var found = notifications.filter(function (n) { return n.id === notificationMatch[1]; })[0];
      if (!found) return json(404, {detail: 'not found'});
      if (notificationMatch[2]) { found.read_at = found.read_at || iso(Date.now()); }
      var detail = {patient_id: PATIENT.id, notification: found};
      if (notificationMatch[2]) detail.unread_count = unreadCount();
      return json(200, detail);
    }
    if (path === '/api/v1/patient/appointments/') return json(200, appointmentPage(q.get('bucket') || 'upcoming'));
    var appointmentMatch = path.match(/^\/api\/v1\/patient\/appointments\/([^/]+)\/$/);
    if (appointmentMatch) {
      var row = appointments.filter(function (a) { return a.id === appointmentMatch[1]; })[0];
      return row ? json(200, row) : json(404, {detail: 'not found'});
    }
    return json(404, {detail: 'Endpoint de démonstration non implémenté : ' + path});
  }

  var realFetch = window.fetch ? window.fetch.bind(window) : null;
  window.fetch = function (input, init) {
    var url;
    try { url = new URL(typeof input === 'string' ? input : input.url, window.location.href); }
    catch (error) { return realFetch ? realFetch(input, init) : Promise.reject(error); }
    if (url.pathname.indexOf('/api/') !== 0) return realFetch ? realFetch(input, init) : Promise.reject(new Error('no network'));
    var method = ((init && init.method) || 'GET').toUpperCase();
    return new Promise(function (resolve) {
      // Small delay so loading states are visible, like a real request.
      setTimeout(function () { resolve(handle(url, method)); }, 120);
    });
  };

  window.__TELESUIVI_DEMO__ = true;
})();
