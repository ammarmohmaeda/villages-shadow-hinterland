/* قرى الظل والظهير — خريطة تفاعلية ولوحة مؤشرات وجدول
   كل رقم في الصفحة يُحسب من ملف البيانات data/villages.geojson */

const CLASSES = ['ظل', 'ظهير', 'مختلطة'];
const COLORS = { 'ظل': '#C0392B', 'ظهير': '#1E7A3C', 'مختلطة': '#8E7CC3' };
const nf = new Intl.NumberFormat('en-US');
const nf1 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const num = (n) => nf.format(Math.round(n));
const dec = (n) => nf1.format(n);

const state = {
  active: new Set(CLASSES),
  maxDist: 60,
  district: '',
  query: '',
  sort: { key: 'p', dir: -1 },
  selected: null,
};

let features = [];
let records = [];
let map = null;
let chartClass = null;
let chartDist = null;

const el = (id) => document.getElementById(id);

/* ---------------- map ---------------- */
function styleFor(feature) {
  return { color: '#2B2B2B', weight: 0.8, opacity: 0.7, fillColor: COLORS[feature.properties.c], fillOpacity: 0.72 };
}

function highlightStyle(feature) {
  return { color: '#111111', weight: 2.2, opacity: 1, fillColor: COLORS[feature.properties.c], fillOpacity: 0.9 };
}

function isVisible(p) {
  // search selects a village; it does not filter the dataset (that is what the chips, district and slider are for)
  return state.active.has(p.c)
    && p.d <= state.maxDist
    && (!state.district || p.m === state.district);
}

function ringPopupHtml(z) {
  return `<div class="popup ring-popup" dir="rtl">
    <strong>${z.zone}</strong>
    <div>مساحة النطاق ${dec(z.area)} كم²</div>
    <div>عدد القرى ${num(z.nvill)}</div>
    <div>السكان (تعداد 2017) ${num(z.pop)} نسمة</div>
  </div>`;
}

function popupHtml(p) {
  return `<div class="popup" dir="rtl">
    <strong>${p.n}</strong>
    <div>${p.c} — ${p.cp == null ? 'لا يوجد رقم تعداد' : num(p.cp) + ' نسمة (تعداد 2017)'}</div>
    <div>مبانٍ ${dec(p.b)}% · زراعة ${dec(p.f)}%</div>
    <div>نطاق المسافة (ZONE_DIST): ${p.zt}</div>
    <div>البعد عن وسط القاهرة ${dec(p.d)} كم</div>
  </div>`;
}

function initMap(data, context) {
  map = L.map('map', { zoomControl: true, scrollWheelZoom: true });

  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);

  // the 20 km ring: light fill plus a defined edge, drawn under the villages
  L.geoJSON(context.band, {
    style: { color: '#B8891C', weight: 2, opacity: 0.95, fill: true, fillColor: '#C99A2E', fillOpacity: 0.16 },
    interactive: false,
  }).addTo(map);
  if (context.rings) {
    // the five distance bands: dashed dividers for the eye, plus a near-invisible fill layer that takes the click
    L.geoJSON(context.rings, { style: { color: '#B8891C', weight: 1.1, opacity: 0.7, fill: false, dashArray: '4 4' }, interactive: false }).addTo(map);
    L.geoJSON(context.rings, {
      style: () => ({ color: '#B8891C', weight: 2, opacity: 0, fill: true, fillColor: '#C99A2E', fillOpacity: 0.03 }),
      onEachFeature: (feature, layer) => {
        layer.bindTooltip('اضغط لعرض بيانات ' + feature.properties.zone, { direction: 'top', sticky: true });
        layer.on('mouseover', () => layer.setStyle({ color: '#8A6A12', opacity: 1, weight: 2.8, fillColor: '#E0B04A', fillOpacity: 0.3 }));
        layer.on('mouseout', () => layer.setStyle({ opacity: 0, weight: 2, fillOpacity: 0.03 }));
        layer.on('click', (e) => {
          L.popup({ autoPan: true })
            .setLatLng(e.latlng)
            .setContent(ringPopupHtml(feature.properties))
            .openOn(map);
        });
      },
    }).addTo(map);
  }
  L.geoJSON(context.cairo, { style: { color: '#111111', weight: 1.6, fill: false, dashArray: '7 3' }, interactive: false }).addTo(map);

  L.geoJSON(data, {
    style: styleFor,
    onEachFeature: (feature, layer) => {
      const p = feature.properties;
      layer.bindTooltip(p.n + ' — ' + p.c + ' — ' + p.zt, { direction: 'top', sticky: true });
      layer.on('click', () => selectVillage(feature, layer, true));
      feature.__idx = records.length;
      records.push({ feature, layer });
    },
  }).addTo(map);

  // first load: the whole 20 km ring, so the band, the Cairo edge and the villages are in frame together
  const ringLayer = L.geoJSON(context.band);
  const fitRing = () => map.fitBounds(ringLayer.getBounds(), { padding: [16, 16] });
  fitRing();

  // "عرض القرى" zooms to the village cluster for detail
  const villageBounds = () => {
    const near = data.features.filter((f) => f.properties.d <= 15);
    return L.geoJSON(near.length ? near : data.features).getBounds();
  };
  window.fitVillages = () => map.fitBounds(villageBounds(), { padding: [24, 24], maxZoom: 11 });
  const btn = document.getElementById('fit-villages');
  if (btn) btn.addEventListener('click', () => window.fitVillages());
  map.attributionControl.setPrefix(false);

  requestAnimationFrame(() => { map.invalidateSize(); fitRing(); });
  window.addEventListener('load', () => { map.invalidateSize(); fitRing(); });
  if ('ResizeObserver' in window) {
    new ResizeObserver(() => map.invalidateSize()).observe(document.getElementById('map'));
  }
}

/* ---------------- selection ---------------- */
function selectVillage(feature, layer, zoom) {
  const p = feature.properties;
  state.selected = p.n;

  records.forEach(({ layer: l, feature: f }) => {
    l.setStyle(f === feature ? highlightStyle(f) : styleFor(f));
  });

  if (layer && zoom) {
    layer.openPopup(popupHtml(p));
    map.fitBounds(layer.getBounds(), { padding: [40, 40], maxZoom: 12 });
    if (window.matchMedia('(max-width: 1040px)').matches) {
      el('details').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  el('details-empty').hidden = true;
  el('details-body').hidden = false;
  el('d-name').textContent = p.n;
  el('d-class').textContent = p.c;
  el('d-zone').textContent = p.zt;
  el('d-district').textContent = p.m;
  el('d-swatch').className = 'swatch swatch-' + (p.c === 'ظل' ? 'shadow' : p.c === 'ظهير' ? 'hinter' : 'mixed');
  el('d-i1').textContent = p.i1.toFixed(3);
  el('d-i2').textContent = p.i2.toFixed(3);
  el('d-i1-bar').style.width = Math.max(0, Math.min(1, p.i1)) * 100 + '%';
  el('d-i2-bar').style.width = Math.max(0, Math.min(1, p.i2)) * 100 + '%';
  el('d-pop').textContent = num(p.p);
  el('d-cen-pop').textContent = p.cp == null ? 'لا يوجد رقم تعداد' : num(p.cp);
  el('d-cen-male').textContent = p.cm == null ? '—' : num(p.cm);
  el('d-cen-female').textContent = p.cf == null ? '—' : num(p.cf);
  el('d-cen-hh').textContent = p.ch == null ? '—' : num(p.ch);
  el('d-cen-dens').textContent = p.cd == null ? '—' : num(p.cd) + ' نسمة/كم²';
  el('d-area').textContent = dec(p.a) + ' كم²';
  el('d-dens').textContent = num(p.k) + ' نسمة/كم²';
  el('d-built').textContent = dec(p.b) + '%';
  el('d-crop').textContent = dec(p.f) + '%';
  el('d-dist').textContent = dec(p.d) + ' كم';
  el('d-border').textContent = dec(p.db) + ' كم';
  el('d-share').textContent = Math.round(p.s * 100) + '%';
  el('d-road').textContent = dec(p.rd) + ' كم';
  el('d-ind').textContent = dec(p.di) + ' كم';
  el('d-ind5').textContent = p.i5 === 0 ? 'لا يوجد' : p.i5 === 1 ? 'موقع واحد' : p.i5 === 2 ? 'موقعان' : num(p.i5) + ' مواقع';
}

/* ---------------- filters ---------------- */
function visibleFeatures() {
  return records.filter((r) => isVisible(r.feature.properties)).map((r) => r.feature);
}

function applyFilters() {
  let shown = 0;
  records.forEach(({ layer, feature }) => {
    const visible = isVisible(feature.properties);
    const onMap = map.hasLayer(layer);
    if (visible) {
      if (!onMap) layer.addTo(map);
      shown += 1;
    } else if (onMap) {
      map.removeLayer(layer);
    }
  });

  const total = features.length;
  el('status').textContent = `تعرض الخريطة ${num(shown)} قرية من ${num(total)}.`;
  return visibleFeatures();
}

function setClassActive(cls, active) {
  if (active) state.active.add(cls); else state.active.delete(cls);
  document.querySelectorAll(`[data-class="${cls}"]`).forEach((btn) => btn.setAttribute('aria-pressed', String(active)));
  render();
}

/* ---------------- dashboard ---------------- */
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

function updateDashboard(list) {
  const props = list.map((f) => f.properties);
  const counts = { 'ظل': 0, 'ظهير': 0, 'مختلطة': 0 };
  props.forEach((p) => { counts[p.c] += 1; });

  el('kpi-count').textContent = num(props.length);
  el('kpi-pop').textContent = num(props.reduce((s, p) => s + (p.cp || 0), 0));
  el('kpi-shadow').textContent = num(counts['ظل']);
  el('kpi-hinter').textContent = num(counts['ظهير']);
  CLASSES.forEach((c) => {
    document.querySelectorAll(`[data-count="${c}"]`).forEach((b) => { b.textContent = num(counts[c]); });
  });

  if (chartClass) {
    chartClass.data.datasets[0].data = CLASSES.map((c) => counts[c]);
    chartClass.update();
  }

  const bins = Array.from({ length: 12 }, () => ({ 'ظل': 0, 'ظهير': 0, 'مختلطة': 0 }));
  props.forEach((p) => {
    const i = Math.min(11, Math.max(0, Math.floor(p.d / 5)));
    bins[i][p.c] += 1;
  });
  if (chartDist) {
    chartDist.data.datasets.forEach((ds) => { ds.data = bins.map((b) => b[ds.label]); });
    chartDist.update();
  }

  const shadow = props.filter((p) => p.c === 'ظل');
  const hinter = props.filter((p) => p.c === 'ظهير');
  const metrics = {
    built: { s: mean(shadow.map((p) => p.b)), h: mean(hinter.map((p) => p.b)), max: 100, fmt: (v) => dec(v) + '%' },
    crop: { s: mean(shadow.map((p) => p.f)), h: mean(hinter.map((p) => p.f)), max: 100, fmt: (v) => dec(v) + '%' },
    density: {
      s: mean(shadow.map((p) => p.k)), h: mean(hinter.map((p) => p.k)),
      max: Math.max(1, mean(shadow.map((p) => p.k)), mean(hinter.map((p) => p.k))), fmt: (v) => num(v),
    },
  };
  document.querySelectorAll('.cmp').forEach((block) => {
    const m = metrics[block.dataset.metric];
    if (!m) return;
    block.querySelector('.fill-shadow').style.width = (m.max ? (m.s / m.max) * 100 : 0) + '%';
    block.querySelector('.fill-hinter').style.width = (m.max ? (m.h / m.max) * 100 : 0) + '%';
    block.querySelector('.v-shadow').textContent = shadow.length ? m.fmt(m.s) : '—';
    block.querySelector('.v-hinter').textContent = hinter.length ? m.fmt(m.h) : '—';
  });
}

function initCharts() {
  Chart.defaults.font.family = '"IBM Plex Sans Arabic", system-ui, sans-serif';
  Chart.defaults.font.size = 12;
  Chart.defaults.color = '#6C6A66';

  chartClass = new Chart(el('chart-class'), {
    type: 'doughnut',
    data: {
      labels: CLASSES,
      datasets: [{ data: [0, 0, 0], backgroundColor: CLASSES.map((c) => COLORS[c]), borderColor: '#FFFFFF', borderWidth: 3 }],
    },
    options: {
      cutout: '62%', responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: { position: 'bottom', labels: { boxWidth: 10, boxHeight: 10, padding: 16, usePointStyle: true } },
        tooltip: {
          rtl: true,
          callbacks: {
            label: (ctx) => {
              const total = ctx.dataset.data.reduce((a, b) => a + b, 0) || 1;
              return `${ctx.label}: ${num(ctx.parsed)} قرية (${num(Math.round((ctx.parsed / total) * 100))}%)`;
            },
          },
        },
      },
    },
  });

  const labels = Array.from({ length: 12 }, (_, i) => num(i * 5 + 5));
  chartDist = new Chart(el('chart-dist'), {
    type: 'bar',
    data: {
      labels,
      datasets: CLASSES.map((c) => ({
        label: c, data: labels.map(() => 0), backgroundColor: COLORS[c], borderWidth: 0, borderRadius: 3, stack: 's',
      })),
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      scales: {
        x: { stacked: true, grid: { display: false }, ticks: { maxRotation: 0, autoSkip: false, font: { size: 10 } } },
        y: { stacked: true, beginAtZero: true, grid: { color: '#EFEDE6' }, ticks: { precision: 0 } },
      },
      plugins: {
        legend: { display: false },
        tooltip: { rtl: true, callbacks: { title: (i) => `حتى ${i[0].label} كم`, label: (c) => `${c.dataset.label}: ${num(c.parsed.y)} قرية` } },
      },
    },
  });
}

/* ---------------- table ---------------- */
const COLS = [
  { key: 'n', label: 'القرية', type: 'text' },
  { key: 'm', label: 'المركز', type: 'text' },
  { key: 'c', label: 'الفئة', type: 'text' },
  { key: 'd', label: 'البعد عن الوسط (كم)', type: 'num' },
  { key: 'p', label: 'السكان التقديري', type: 'num' },
  { key: 'rd', label: 'الطرق (كم)', type: 'num' },
  { key: 'di', label: 'الصناعة (كم)', type: 'num' },
  { key: 'i5', label: 'صناعة داخل 5 كم', type: 'num' },
  { key: 'cp', label: 'سكان 2017', type: 'num' },
  { key: 'ch', label: 'أسر 2017', type: 'num' },
  { key: 'b', label: 'المباني %', type: 'num' },
  { key: 'f', label: 'الزراعة %', type: 'num' },
  { key: 'k', label: 'الكثافة', type: 'num' },
];

function sortRows(rows) {
  const { key, dir } = state.sort;
  const col = COLS.find((c) => c.key === key) || COLS[0];
  return rows.slice().sort((a, b) => {
    const va = a.properties[key];
    const vb = b.properties[key];
    if (col.type === 'num') return (va - vb) * dir;
    return String(va).localeCompare(String(vb), 'ar') * dir;
  });
}

function renderTable(list) {
  const rows = sortRows(list);
  el('table-count').textContent = `${num(rows.length)} قرية`;
  el('villages-tbody').innerHTML = rows.map((f) => {
    const p = f.properties;
    const cls = p.c === 'ظل' ? 'shadow' : p.c === 'ظهير' ? 'hinter' : 'mixed';
    return `<tr data-idx="${f.__idx}" tabindex="0">
      <td class="col-name">${p.n}</td>
      <td>${p.m}</td>
      <td><span class="tag tag-${cls}">${p.c}</span></td>
      <td class="num">${p.cp == null ? '—' : num(p.cp)}</td>
      <td class="num">${p.ch == null ? '—' : num(p.ch)}</td>
      <td class="num">${dec(p.d)}</td>
      <td class="num">${dec(p.rd)}</td>
      <td class="num">${dec(p.di)}</td>
      <td class="num">${num(p.i5)}</td>
      <td class="num">${num(p.p)}</td>
      <td class="num">${dec(p.b)}</td>
      <td class="num">${dec(p.f)}</td>
      <td class="num">${num(p.k)}</td>
    </tr>`;
  }).join('');

  el('villages-tbody').querySelectorAll('tr').forEach((tr) => {
    const go = () => {
      const rec = records[Number(tr.dataset.idx)];
      if (rec) {
        if (!map.hasLayer(rec.layer)) rec.layer.addTo(map);
        selectVillage(rec.feature, rec.layer, true);
      }
    };
    tr.addEventListener('click', go);
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  });

  document.querySelectorAll('.sort').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.key === state.sort.key);
    btn.dataset.dir = btn.dataset.key === state.sort.key ? (state.sort.dir > 0 ? 'asc' : 'desc') : '';
  });
}

function downloadCsv() {
  const list = visibleFeatures();
  const head = ['القرية', 'المركز', 'الفئة', 'الفئة (تصنيف ثنائي)',
    'سكان التعداد 2017', 'ذكور التعداد 2017', 'إناث التعداد 2017', 'أسر التعداد 2017', 'الكثافة من التعداد',
    'السكان تقدير WorldPop 2020', 'البعد عن وسط القاهرة (كم)',
    'أقرب طريق رئيسي (كم)', 'أقرب منطقة صناعية (كم)', 'مواقع صناعية داخل 5 كم',
    'المساحة (كم2)', 'الكثافة من تقدير 2020 (نسمة/كم2)', 'نسبة المباني %', 'نسبة الزراعة %',
    'البعد عن حدود المحافظة (كم)', 'نسبة المساحة داخل النطاق', 'مؤشر الظل', 'مؤشر الظهير', 'الاسم الأصلي في قاعدة الحدود'];
  const lines = [head.join(',')];
  sortRows(list).forEach((f) => {
    const p = f.properties;
    lines.push([p.n, p.m, p.c, p.c2, p.cp, p.cm, p.cf, p.ch, p.cd, p.p, p.d, p.rd, p.di, p.i5, p.a, p.k, p.b, p.f, p.db, p.s, p.i1, p.i2, p.src || '']
      .map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','));
  });
  const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'villages_cairo_20km.csv';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ---------------- compare ---------------- */
const CMP_ROWS = [
  { label: 'الفئة', get: (p) => p.c },
  { label: 'المركز', get: (p) => p.m },
  { label: 'سكان التعداد 2017', get: (p) => (p.cp == null ? '—' : num(p.cp)) },
  { label: 'أسر التعداد 2017', get: (p) => (p.ch == null ? '—' : num(p.ch)) },
  { label: 'السكان تقدير WorldPop 2020', get: (p) => num(p.p) },
  { label: 'أقرب طريق رئيسي (كم)', get: (p) => dec(p.rd) },
  { label: 'أقرب منطقة صناعية (كم)', get: (p) => dec(p.di) },
  { label: 'مواقع صناعية داخل 5 كم', get: (p) => num(p.i5) },
  { label: 'المساحة (كم²)', get: (p) => dec(p.a) },
  { label: 'الكثافة (نسمة/كم²)', get: (p) => num(p.k) },
  { label: 'نسبة المباني', get: (p) => dec(p.b) + '%' },
  { label: 'نسبة الزراعة', get: (p) => dec(p.f) + '%' },
  { label: 'البعد عن وسط القاهرة', get: (p) => dec(p.d) + ' كم' },
  { label: 'مؤشر الظل', get: (p) => p.i1.toFixed(3) },
  { label: 'مؤشر الظهير', get: (p) => p.i2.toFixed(3) },
];

function initCompare() {
  const opts = records
    .slice()
    .sort((a, b) => a.feature.properties.n.localeCompare(b.feature.properties.n, 'ar'))
    .map((r) => {
      const p = r.feature.properties;
      return `<option value="${p.n}|${p.m}">${p.n} — ${p.m}</option>`;
    }).join('');
  el('cmp-a').innerHTML = '<option value="">اختر قرية</option>' + opts;
  el('cmp-b').innerHTML = '<option value="">اختر قرية</option>' + opts;

  const render = () => {
    const a = records.find((r) => `${r.feature.properties.n}|${r.feature.properties.m}` === el('cmp-a').value);
    const b = records.find((r) => `${r.feature.properties.n}|${r.feature.properties.m}` === el('cmp-b').value);
    if (!a || !b) { el('cmp-body').hidden = true; el('cmp-note').hidden = false; return; }
    const pa = a.feature.properties, pb = b.feature.properties;
    el('cmp-head-a').textContent = pa.n;
    el('cmp-head-b').textContent = pb.n;
    el('cmp-rows').innerHTML = CMP_ROWS.map((row) => `<tr><th scope="row">${row.label}</th><td>${row.get(pa)}</td><td>${row.get(pb)}</td></tr>`).join('');
    el('cmp-body').hidden = false;
    el('cmp-note').hidden = true;
  };
  el('cmp-a').addEventListener('change', render);
  el('cmp-b').addEventListener('change', render);
}

/* ---------------- search ---------------- */
function initSearch() {
  const input = el('search');
  const box = el('search-results');

  const render = () => {
    const q = input.value.trim();
    state.query = q.length >= 2 ? q : '';
    if (!state.query) { box.hidden = true; box.innerHTML = ''; return; }

    const hits = records
      .filter((r) => r.feature.properties.n.includes(state.query))
      .sort((a, b) => b.feature.properties.p - a.feature.properties.p)
      .slice(0, 6);

    box.innerHTML = hits.length
      ? hits.map((r) => {
          const p = r.feature.properties;
          return `<li role="option"><button type="button" data-idx="${records.indexOf(r)}">
            <span>${p.n}</span><span class="meta">${p.c} · ${p.m} · ${p.cp == null ? '—' : num(p.cp)} نسمة</span></button></li>`;
        }).join('')
      : '<li><button type="button" disabled>لا توجد قرية بهذا الاسم</button></li>';
    box.hidden = false;

    box.querySelectorAll('button[data-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rec = records[Number(btn.dataset.idx)];
        input.value = rec.feature.properties.n;
        box.hidden = true;
        if (!map.hasLayer(rec.layer)) {
          state.active.add(rec.feature.properties.c);
          document.querySelectorAll(`[data-class="${rec.feature.properties.c}"]`).forEach((b) => b.setAttribute('aria-pressed', 'true'));
          rec.layer.addTo(map);
        }
        renderAll();
        selectVillage(rec.feature, rec.layer, true);
      });
    });
  };

  input.addEventListener('input', render);
  input.addEventListener('focus', () => { if (state.query) render(); });
  document.addEventListener('click', (e) => { if (!e.target.closest('.search-field')) box.hidden = true; });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { box.hidden = true; input.blur(); }
    if (e.key === 'Enter') { const first = box.querySelector('button[data-idx]'); if (first) first.click(); }
  });
}

/* ---------------- boot ---------------- */
function renderAll() {
  const list = applyFilters();
  updateDashboard(list);
  renderTable(list);
}

async function boot() {
  const [geo, context, ringsGeo, roadsGeo, indGeo] = await Promise.all([
    fetch('data/villages.geojson').then((r) => r.json()),
    fetch('data/study_area.json').then((r) => r.json()),
    fetch('data/rings.json').then((r) => r.json()).catch(() => null),
    fetch('data/roads.json').then((r) => r.json()).catch(() => null),
    fetch('data/industrial.json').then((r) => r.json()).catch(() => null),
  ]);

  features = geo.features;
  context.rings = ringsGeo;
  initMap(geo, context);
  if (typeof Chart !== 'undefined') {
    initCharts();
  } else {
    document.querySelectorAll('.chart-box').forEach((b) => { b.innerHTML = '<p class="note">تعذر تحميل مكتبة الرسوم. تحقق من اتصال الإنترنت.</p>'; });
  }
  initSearch();
  initCompare();

  const districts = [...new Set(features.map((f) => f.properties.m))].sort((a, b) => a.localeCompare(b, 'ar'));
  el('district').insertAdjacentHTML('beforeend', districts.map((d) => `<option value="${d}">${d}</option>`).join(''));

  const slider = el('distance');
  const maxD = Math.ceil(Math.max(...features.map((f) => f.properties.d)));
  slider.max = String(maxD);
  slider.value = String(maxD);
  state.maxDist = maxD;
  el('distance-out').textContent = maxD + ' كم';

  document.querySelectorAll('[data-class]').forEach((btn) => {
    btn.addEventListener('click', () => setClassActive(btn.dataset.class, !state.active.has(btn.dataset.class)));
  });

  slider.addEventListener('input', () => {
    state.maxDist = Number(slider.value);
    el('distance-out').textContent = num(state.maxDist) + ' كم';
    renderAll();
  });

  el('district').addEventListener('change', (e) => { state.district = e.target.value; renderAll(); });

  document.querySelectorAll('.sort').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.key;
      state.sort = state.sort.key === key ? { key, dir: -state.sort.dir } : { key, dir: key === 'n' || key === 'm' || key === 'c' ? 1 : -1 };
      renderAll();
    });
  });

  if (roadsGeo || indGeo) {
    const pane = map.createPane('helpers');
    pane.style.zIndex = 350;
    const roadLayer = roadsGeo ? L.geoJSON(roadsGeo, {
      pane: 'helpers',
      style: (f) => ({
        color: f.properties.HW === 'motorway' ? '#B4552B' : f.properties.HW === 'trunk' ? '#C98A2E' : '#D8A94A',
        weight: f.properties.HW === 'motorway' ? 2.2 : 1.5,
        opacity: 0.85,
      }),
      interactive: false,
    }) : null;
    const indLayer = indGeo ? L.geoJSON(indGeo, {
      pane: 'helpers',
      style: () => ({ color: '#2F3B47', weight: 1, fillColor: '#5B6B7A', fillOpacity: 0.4 }),
      interactive: false,
    }) : null;
    const wire = (id, layer) => {
      const box = el(id);
      if (!box || !layer) { if (box) box.disabled = true; return; }
      box.addEventListener('change', () => { if (box.checked) layer.addTo(map); else map.removeLayer(layer); });
    };
    wire('layer-roads', roadLayer);
    wire('layer-ind', indLayer);
  }

  el('download-csv').addEventListener('click', downloadCsv);

  renderAll();
}

boot().catch((err) => {
  el('status').textContent = 'تعذر تحميل بيانات القرى. تأكد من وجود مجلد data بجانب ملف index.html.';
  console.error(err);
});
