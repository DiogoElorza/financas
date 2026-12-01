'use strict';
/* Finanças — PWA pessoal. Dados só neste aparelho (localStorage). */
const $ = s => document.querySelector(s);
const KEY = 'fin.v1', PKEY = 'fin.pluggy';
const PLUGGY = 'https://api.pluggy.ai';
const brl = v => (v < 0 ? '-' : '') + 'R$ ' + Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ym = d => d.slice(0, 7);
const today = () => new Date().toISOString().slice(0, 10);

const DEFAULT_SOURCES = [
  { id: 'nu-conta', name: 'Nubank conta', kind: 'conta' },
  { id: 'nu-cartao', name: 'Nubank cartão', kind: 'cartao' },
  { id: 'day-cartao', name: 'Daycoval cartão', kind: 'cartao' },
  { id: 'brad-conta', name: 'Bradesco conta', kind: 'conta' },
];

let S = load();
let cur = ym(today());
let editing = null;

function load() {
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.txs) return s; } catch (e) {}
  return { txs: [], rules: [], budgets: {}, sources: DEFAULT_SOURCES.slice(), lastSync: null };
}
function save() { localStorage.setItem(KEY, JSON.stringify(S)); }
const pcfg = () => { try { return JSON.parse(localStorage.getItem(PKEY)) || {}; } catch (e) { return {}; } };
const src = id => S.sources.find(s => s.id === id) || { id, name: id, kind: 'conta' };
const isIgn = t => t.cat === P.IGNORADA;
const isInc = t => t.cat === 'Receitas';
const EXP_CATS = P.CATS.filter(c => c !== 'Receitas' && c !== P.IGNORADA);

function catFor(t) {
  const c = P.categorize(t.desc, t.amount, S.rules, t.ext);
  // estorno/crédito no cartão que não é pagamento de fatura: abate gasto, não é receita
  if (c === 'Receitas' && src(t.source).kind === 'cartao') return 'Outros';
  return c;
}

/* ---------- navegação ---------- */
document.querySelectorAll('nav button').forEach(b => b.onclick = () => show(b.dataset.v));
function show(v) {
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  document.querySelectorAll('.view').forEach(x => x.hidden = x.id !== 'v-' + v);
  render();
}
function shiftMonth(n) {
  const [y, m] = cur.split('-').map(Number); const d = new Date(y, m - 1 + n, 1);
  cur = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; render();
}
$('#mPrev').onclick = () => shiftMonth(-1);
$('#mNext').onclick = () => shiftMonth(1);

function render() {
  const [y, m] = cur.split('-').map(Number);
  const lbl = new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  $('#mLabel').textContent = lbl[0].toUpperCase() + lbl.slice(1);
  renderAlerts(); renderResumo(); renderLista(); renderSync(); renderAjustes();
}

/* ---------- resumo ---------- */
function monthTx(mo) { return S.txs.filter(t => ym(t.date) === mo); }
function spentByCat(mo) {
  const r = {}; monthTx(mo).forEach(t => { if (!isIgn(t) && !isInc(t)) r[t.cat] = (r[t.cat] || 0) - t.amount; }); return r;
}
function prevMonths(n) {
  const [y, m] = cur.split('-').map(Number); const out = [];
  for (let i = 1; i <= n; i++) { const d = new Date(y, m - 1 - i, 1); out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`); }
  return out;
}

function renderResumo() {
  const txs = monthTx(cur);
  const gastos = txs.filter(t => !isIgn(t) && !isInc(t)).reduce((a, t) => a - t.amount, 0);
  const entradas = txs.filter(isInc).reduce((a, t) => a + t.amount, 0);
  $('#kGastos').textContent = brl(gastos); $('#kGastos').className = 'neg';
  $('#kEntradas').textContent = brl(entradas); $('#kEntradas').className = 'pos';
  const sal = entradas - gastos; $('#kSaldo').textContent = brl(sal); $('#kSaldo').className = sal < 0 ? 'neg' : 'pos';

  const by = spentByCat(cur);
  const prev = prevMonths(3).map(spentByCat);
  const withData = prev.filter(p => Object.keys(p).length);
  const avg = c => withData.length ? withData.reduce((a, p) => a + (p[c] || 0), 0) / withData.length : null;
  const cats = EXP_CATS.filter(c => by[c] || S.budgets[c]).sort((a, b) => (by[b] || 0) - (by[a] || 0));
  const max = Math.max(1, ...cats.map(c => by[c] || 0));

  // projeção no mês corrente
  const [y, m] = cur.split('-').map(Number);
  const dim = new Date(y, m, 0).getDate();
  const isCur = cur === ym(today());
  const frac = isCur ? new Date().getDate() / dim : 1;

  const alertas = [];
  $('#porCat').innerHTML = cats.length ? cats.map(c => {
    const v = by[c] || 0, b = +S.budgets[c] || 0, a = avg(c);
    let cls = '', pct;
    if (b) {
      pct = v / b;
      if (pct >= 1) { cls = 'over'; alertas.push(['over', `${c}: ${brl(v)} de ${brl(b)} — orçamento estourado em ${brl(v - b)}`]); }
      else if (pct >= .8) { cls = 'warn'; alertas.push(['warn', `${c}: ${Math.round(pct * 100)}% do orçamento usado`]); }
      else if (isCur && frac > .15 && v / frac > b * 1.05) { cls = 'warn'; alertas.push(['warn', `${c}: no ritmo atual, fecha o mês em ~${brl(v / frac)} (orçamento ${brl(b)})`]); }
    }
    const w = Math.min(100, (b ? v / b : v / max) * 100);
    return `<div class="cat"><div class="top"><span>${c}</span><b>${brl(v)}</b></div>
      <div class="track ${cls}"><i style="width:${w}%"></i></div>
      <small>${b ? `orçamento ${brl(b)} · ` : ''}${a != null ? `média 3 meses ${brl(a)}` : ''}</small></div>`;
  }).join('') : '<div class="vazio">Nenhum gasto neste mês. Sincronize ou importe um arquivo.</div>';
  $('#alertas').innerHTML = alertas.map(([k, t]) => `<div class="alerta ${k}">${t}</div>`).join('');

  const bySrc = {};
  txs.filter(t => !isIgn(t) && !isInc(t)).forEach(t => bySrc[t.source] = (bySrc[t.source] || 0) - t.amount);
  const ss = Object.keys(bySrc).sort((a, b) => bySrc[b] - bySrc[a]);
  $('#porFonte').innerHTML = ss.length ? ss.map(s => `<div class="cat"><div class="top"><span>${esc(src(s).name)}</span><b>${brl(bySrc[s])}</b></div></div>`).join('') : '<div class="vazio">—</div>';

  const top = txs.filter(t => !isIgn(t) && !isInc(t) && t.amount < 0).sort((a, b) => a.amount - b.amount).slice(0, 5);
  $('#maiores').innerHTML = top.length ? top.map(txRow).join('') : '<div class="vazio">—</div>';
  bindRows('#maiores');
}

/* ---------- lançamentos ---------- */
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
function txRow(t) {
  return `<div class="tx ${isIgn(t) ? 'ign' : ''}" data-id="${t.id}"><div class="d"><div>${esc(t.desc)}</div>
    <small>${t.date.split('-').reverse().join('/')} · ${esc(t.cat)} · ${esc(src(t.source).name)}${t.pending ? ' · pendente' : ''}</small></div>
    <b class="${t.amount < 0 ? 'neg' : 'pos'}">${brl(t.amount)}</b></div>`;
}
function bindRows(sel) { document.querySelectorAll(sel + ' .tx').forEach(el => el.onclick = () => openTx(el.dataset.id)); }

function renderLista() {
  const q = P.norm($('#fBusca').value), fc = $('#fCat').value;
  const txs = monthTx(cur).filter(t => (!q || P.norm(t.desc).includes(q)) && (!fc || t.cat === fc))
    .sort((a, b) => b.date.localeCompare(a.date) || a.amount - b.amount);
  let html = '', last = '';
  txs.forEach(t => {
    if (t.date !== last) { last = t.date; html += `<div class="dia">${new Date(t.date + 'T12:00').toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })}</div>`; }
    html += txRow(t);
  });
  $('#lista').innerHTML = html || '<div class="vazio">Nada aqui.</div>';
  bindRows('#lista');
}
$('#fBusca').oninput = renderLista;
$('#fCat').onchange = renderLista;

function fillSelect(sel, opts, val) { sel.innerHTML = opts.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join(''); if (val != null) sel.value = val; }

function openTx(id) {
  editing = id ? S.txs.find(t => t.id === id) : null;
  $('#dlgTit').textContent = editing ? 'Editar lançamento' : 'Novo lançamento';
  $('#dData').value = editing ? editing.date : today();
  $('#dDesc').value = editing ? editing.desc : '';
  $('#dValor').value = editing ? String(editing.amount).replace('.', ',') : '';
  fillSelect($('#dCat'), P.CATS.map(c => [c, c]), editing ? editing.cat : 'Outros');
  fillSelect($('#dFonte'), S.sources.map(s => [s.id, s.name]), editing ? editing.source : S.sources[0].id);
  $('#dRegra').checked = false;
  $('#dDel').hidden = !editing;
  $('#dlg').showModal();
}
$('#btnNovo').onclick = () => openTx(null);
$('#dlg').addEventListener('close', () => {
  const v = $('#dlg').returnValue;
  if (v === 'del' && editing) {
    if (confirm('Excluir este lançamento?')) { S.txs = S.txs.filter(t => t !== editing); save(); render(); }
    return;
  }
  if (v !== 'ok') return;
  const amount = P.parseNum($('#dValor').value);
  if (isNaN(amount)) { alert('Valor inválido'); return; }
  const t = editing || { id: 'm' + Date.now().toString(36), manual: true };
  Object.assign(t, { date: $('#dData').value, desc: $('#dDesc').value.trim(), amount, source: $('#dFonte').value });
  const newCat = $('#dCat').value;
  if (newCat !== t.cat) t.manualCat = true;
  t.cat = newCat;
  if (!editing) S.txs.push(t);
  if ($('#dRegra').checked) {
    const kw = P.norm(t.desc).replace(/\s*\d+\/\d+$/, '').replace(/\s+PARCELA.*$/, '').slice(0, 40);
    addRule(kw, newCat);
  }
  save(); render();
});

/* ---------- regras / orçamento / fontes ---------- */
function addRule(kw, cat) {
  kw = P.norm(kw); if (!kw) return;
  S.rules = S.rules.filter(r => r[0] !== kw); S.rules.unshift([kw, cat]);
  let n = 0;
  S.txs.forEach(t => { if (!t.manualCat) { const c = catFor(t); if (c !== t.cat) { t.cat = c; n++; } } });
  save(); toast(`Regra criada. ${n} lançamento(s) recategorizado(s).`);
}
$('#rAdd').onclick = () => { addRule($('#rKw').value, $('#rCat').value); $('#rKw').value = ''; render(); };
$('#btnRecat').onclick = () => {
  let n = 0; S.txs.forEach(t => { if (!t.manualCat) { const c = catFor(t); if (c !== t.cat) { t.cat = c; n++; } } });
  save(); render(); toast(`${n} lançamento(s) recategorizado(s).`);
};

function renderAjustes() {
  fillSelect($('#rCat'), P.CATS.map(c => [c, c]), $('#rCat').value || 'Outros');
  $('#regrasList').innerHTML = S.rules.map((r, i) => `<div class="regra"><span>${esc(r[0])} → <b>${esc(r[1])}</b></span><button data-i="${i}">remover</button></div>`).join('');
  document.querySelectorAll('#regrasList button').forEach(b => b.onclick = () => { S.rules.splice(+b.dataset.i, 1); save(); render(); });

  $('#orcList').innerHTML = EXP_CATS.map(c => `<div class="orc"><span>${c}</span><input data-c="${esc(c)}" inputmode="decimal" placeholder="—" value="${S.budgets[c] ? String(S.budgets[c]).replace('.', ',') : ''}"></div>`).join('');
  document.querySelectorAll('#orcList input').forEach(i => i.onchange = () => {
    const v = P.parseNum(i.value); if (isNaN(v) || v <= 0) delete S.budgets[i.dataset.c]; else S.budgets[i.dataset.c] = v; save(); renderResumo();
  });

  $('#fontesList').innerHTML = S.sources.map((s, i) => `<div class="regra"><span>${esc(s.name)} <small class="muted">(${s.kind}${s.pluggy ? ', Pluggy' : ''})</small></span>
    ${s.pluggy ? `<label class="chk" style="margin:0"><input type="checkbox" data-i="${i}" ${s.invert ? 'checked' : ''}> inverter sinal</label>` : ''}</div>`).join('');
  document.querySelectorAll('#fontesList input').forEach(c => c.onchange = () => {
    const s = S.sources[+c.dataset.i]; s.invert = c.checked;
    S.txs.forEach(t => { if (t.source === s.id) { t.amount = -t.amount; if (!t.manualCat) t.cat = catFor(t); } });
    save(); render();
  });

  const opts = [['', 'Todas as categorias']].concat(P.CATS.map(c => [c, c]));
  const fv = $('#fCat').value; fillSelect($('#fCat'), opts, fv);
  const p = pcfg();
  if (document.activeElement && document.activeElement.closest('#v-ajustes')) return;
  $('#pId').value = p.clientId || ''; $('#pSecret').value = p.clientSecret || ''; $('#pItems').value = (p.items || []).join('\n');
}
$('#pSalvar').onclick = () => {
  const items = $('#pItems').value.split(/\s+/).map(s => s.trim()).filter(Boolean);
  localStorage.setItem(PKEY, JSON.stringify({ clientId: $('#pId').value.trim(), clientSecret: $('#pSecret').value.trim(), items }));
  toast('Chaves salvas. Sincronizando…'); renderSync(); sync(false);
};

/* ---------- Pluggy ---------- */
function renderSync() {
  const p = pcfg();
  $('#syncInfo').textContent = !p.clientId ? 'Configure as chaves do Meu Pluggy em Ajustes.'
    : syncing ? 'Sincronizando…'
    : `${(p.items || []).length} conexão(ões). Sincroniza sozinho ao abrir o app (a cada ${AUTO_H} h). Última: ${S.lastSync ? new Date(S.lastSync).toLocaleString('pt-BR') : 'nunca'}.`;
  fillSelect($('#impFonte'), S.sources.map(s => [s.id, s.name]), $('#impFonte').value || 'nu-cartao');
  if (!$('#impMes').value) $('#impMes').value = cur;
}
const log = (sel, msg) => { const el = $(sel); el.textContent += msg + '\n'; el.scrollTop = el.scrollHeight; };

async function pj(path, opt = {}, key) {
  const r = await fetch(PLUGGY + path, { ...opt, headers: { 'Content-Type': 'application/json', ...(key ? { 'X-API-KEY': key } : {}) } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${r.status} em ${path.split('?')[0]}: ${body.message || JSON.stringify(body).slice(0, 200)}`);
  return body;
}

const AUTO_H = 3;                       // sincroniza sozinho se a última foi há mais de 3 h
const ST_MSG = {
  LOGIN_ERROR: 'a autorização foi recusada ou expirou',
  OUTDATED: 'a conexão está desatualizada (o banco não respondeu)',
  WAITING_USER_INPUT: 'o banco está pedindo uma confirmação sua',
  WAITING_USER_ACTION: 'o banco está pedindo uma confirmação sua',
};
let syncing = false;

async function sync(auto) {
  const p = pcfg();
  if (syncing) return;
  if (!p.clientId || !p.clientSecret || !(p.items || []).length) {
    if (!auto) log('#syncLog', 'Faltam Client ID, Client Secret ou Item IDs (Ajustes).');
    return;
  }
  syncing = true; $('#btnSync').disabled = true; $('#syncLog').textContent = '';
  $('#syncInfo').textContent = 'Sincronizando…';
  const alerts = []; let novos = 0, atual = 0, okItems = 0;
  try {
    const { apiKey } = await pj('/auth', { method: 'POST', body: JSON.stringify({ clientId: p.clientId, clientSecret: p.clientSecret }) });
    const since = S.lastSync ? new Date(new Date(S.lastSync).getTime() - 20 * 864e5) : new Date(Date.now() - 365 * 864e5);
    const dateFrom = since.toISOString().slice(0, 10);
    for (const itemId of p.items) {
      try {                                   // um banco com problema não impede os outros
        const item = await pj(`/items/${itemId}`, {}, apiKey);
        const nome = item.connector?.name || itemId;
        log('#syncLog', `${nome}: status ${item.status}${item.lastUpdatedAt ? ', dados de ' + new Date(item.lastUpdatedAt).toLocaleString('pt-BR') : ''}`);
        if (ST_MSG[item.status]) alerts.push(`${nome}: ${ST_MSG[item.status]}. Abra o meu.pluggy.ai e reconecte esse banco.`);
        const exp = item.consentExpiresAt && new Date(item.consentExpiresAt);
        if (exp) {
          const dias = Math.ceil((exp - Date.now()) / 864e5);
          if (dias <= 15) alerts.push(`${nome}: a autorização ${dias > 0 ? 'vence em ' + dias + ' dia(s)' : 'venceu'} (${exp.toLocaleDateString('pt-BR')}). Renove no meu.pluggy.ai.`);
        }
        const accs = (await pj(`/accounts?itemId=${itemId}`, {}, apiKey)).results || [];
        for (const a of accs) {
          const sid = 'p:' + a.id;
          let s = S.sources.find(x => x.id === sid);
          if (!s) {
            s = { id: sid, name: `${item.connector?.name || 'Banco'} ${a.type === 'CREDIT' ? 'cartão' : 'conta'}${a.number ? ' ' + String(a.number).slice(-4) : ''}`, kind: a.type === 'CREDIT' ? 'cartao' : 'conta', pluggy: true };
            S.sources.push(s);
          }
          let path = `/v2/transactions?accountId=${a.id}&dateFrom=${dateFrom}`, n = 0;
          while (path) {
            const pg = await pj(path, {}, apiKey);
            for (const t of pg.results || []) {
              let amt = t.amountInAccountCurrency != null ? t.amountInAccountCurrency : t.amount;
              if (s.kind === 'cartao') amt = -amt;            // Pluggy: compra no cartão vem positiva
              if (s.invert) amt = -amt;
              const cc = t.creditCardMetadata;
              let desc = t.description || t.descriptionRaw || '(sem descrição)';
              if (cc && cc.totalInstallments > 1 && !/\d+\/\d+/.test(desc)) desc += ` ${cc.installmentNumber}/${cc.totalInstallments}`;
              const tx = { id: 'p' + t.id, source: sid, date: P.parseDate(t.date), desc, amount: Math.round(amt * 100) / 100, ext: t.category || '', pending: t.status === 'PENDING' };
              const old = S.txs.find(x => x.id === tx.id);
              if (old) { const keep = old.manualCat ? old.cat : null; Object.assign(old, tx); old.cat = keep || catFor(old); atual++; }
              else { tx.cat = catFor(tx); S.txs.push(tx); novos++; }
              n++;
            }
            path = pg.next ? '/v2/transactions' + pg.next : null;
          }
          log('#syncLog', `  ${s.name}: ${n} lançamento(s) desde ${dateFrom.split('-').reverse().join('/')}`);
        }
        okItems++;
      } catch (e) {
        log('#syncLog', `${itemId}: erro ${e.message}`);
        alerts.push(/^40[0134]/.test(e.message) ? `Item ${itemId.slice(0, 8)}…: não encontrado nesta aplicação do Pluggy. Confira o Item ID em Ajustes.` : `Item ${itemId.slice(0, 8)}…: ${e.message}`);
      }
    }
    if (okItems) S.lastSync = new Date().toISOString();
    log('#syncLog', `Pronto: ${novos} novo(s), ${atual} atualizado(s).`);
  } catch (e) {
    log('#syncLog', 'Erro: ' + e.message);
    alerts.push(/^(400|401|403)/.test(e.message) ? 'Client ID ou Client Secret recusados pelo Pluggy. Confira em Ajustes.'
      : 'Sem conexão com o Pluggy agora. O app tenta de novo na próxima abertura.');
  }
  S.alerts = alerts; save();
  syncing = false; $('#btnSync').disabled = false; render();
  if (novos) toast(`${novos} lançamento(s) novo(s) sincronizado(s).`);
  else if (auto && alerts.length) toast('Sincronização com pendência: veja o aviso no Resumo.');
}
$('#btnSync').onclick = () => sync(false);

function autoSync() {
  const p = pcfg();
  if (!p.clientId || !navigator.onLine) return;
  if (S.lastSync && Date.now() - new Date(S.lastSync) < AUTO_H * 36e5) return;
  sync(true);
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') autoSync(); });
window.addEventListener('online', autoSync);

function renderAlerts() {
  let box = $('#alertas');
  if (!box) { box = document.createElement('div'); box.id = 'alertas'; $('#v-resumo').prepend(box); }
  const p = pcfg(), al = (S.alerts || []).slice();
  if (!p.clientId) al.unshift('Conexão automática ainda não configurada: preencha as chaves do Meu Pluggy em Ajustes (uma vez só).');
  box.innerHTML = al.map(m => `<div class="alerta">⚠ ${esc(m)}</div>`).join('');
}

/* ---------- importação de arquivo ---------- */
let pdfjs = null;
function loadPdfJs() {
  if (pdfjs) return Promise.resolve(pdfjs);
  const base = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
  return new Promise((ok, err) => {
    const s = document.createElement('script'); s.src = base + 'pdf.min.js';
    s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.js'; pdfjs = window.pdfjsLib; ok(pdfjs); };
    s.onerror = () => err(new Error('Não consegui carregar o leitor de PDF (precisa de internet).'));
    document.head.appendChild(s);
  });
}
async function pdfLines(file) {
  const lib = await loadPdfJs();
  const doc = await lib.getDocument({ data: await file.arrayBuffer() }).promise;
  let lines = [];
  for (let i = 1; i <= doc.numPages; i++) lines = lines.concat(P.pdfItemsToLines((await (await doc.getPage(i)).getTextContent()).items));
  return lines;
}
$('#impArq').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  $('#impLog').textContent = '';
  const source = $('#impFonte').value, kind = src(source).kind;
  try {
    const ext = f.name.split('.').pop().toLowerCase();
    let r;
    if (ext === 'pdf') r = P.importLines(await pdfLines(f), kind, $('#impMes').value);
    else {
      const buf = await f.arrayBuffer();
      let text = new TextDecoder('utf-8').decode(buf);
      if (text.includes('�')) text = new TextDecoder('windows-1252').decode(buf);
      r = /<OFX>|OFXHEADER/i.test(text) ? P.importOFX(text) : ext === 'txt' ? P.importLines(text.split(/\r?\n/), kind, $('#impMes').value) : P.importCSV(text, kind);
    }
    const txs = P.withIds(r.txs, source);
    let novos = 0;
    txs.forEach(t => { if (!S.txs.some(x => x.id === t.id)) { t.cat = catFor(t); S.txs.push(t); novos++; } });
    save(); render();
    log('#impLog', `${r.format}: ${r.txs.length} lido(s), ${novos} novo(s), ${r.txs.length - novos} já existia(m).`);
    r.erros.slice(0, 10).forEach(x => log('#impLog', '  ' + x));
    if (!r.txs.length) log('#impLog', 'Nada reconhecido. Confira a conta escolhida e o formato do arquivo.');
  } catch (err) { log('#impLog', 'Erro: ' + err.message); }
  e.target.value = '';
};

/* ---------- backup ---------- */
function download(name, text, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
$('#bkExp').onclick = () => download(`financas-backup-${today()}.json`, JSON.stringify(S), 'application/json');
$('#bkImp').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const d = JSON.parse(await f.text()); if (!d.txs) throw new Error('arquivo não é backup deste app');
    if (confirm(`Substituir os dados atuais por ${d.txs.length} lançamentos do backup?`)) { S = d; save(); render(); }
  } catch (err) { alert('Backup inválido: ' + err.message); }
  e.target.value = '';
};
$('#bkCsv').onclick = () => {
  const rows = [['data', 'descricao', 'valor', 'categoria', 'conta']].concat(
    S.txs.slice().sort((a, b) => a.date.localeCompare(b.date)).map(t => [t.date, t.desc, String(t.amount).replace('.', ','), t.cat, src(t.source).name]));
  download(`financas-${today()}.csv`, '﻿' + rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n'), 'text/csv');
};

function toast(msg) {
  const t = document.createElement('div'); t.textContent = msg;
  t.style.cssText = 'position:fixed;left:50%;bottom:90px;transform:translateX(-50%);background:#222;color:#fff;padding:10px 14px;border-radius:10px;z-index:20;font-size:14px;max-width:90vw';
  document.body.appendChild(t); setTimeout(() => t.remove(), 3000);
}

const APP_VERSION = '3 (01/12/2026)';
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const hadSW = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update(); });
  });
  let reloaded = false;   // versão nova assumiu: recarrega uma vez para já usar os arquivos novos
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadSW && !reloaded) { reloaded = true; location.reload(); } });
}
{ const v = document.createElement('p'); v.className = 'muted'; v.style.textAlign = 'center';
  v.textContent = 'Versão do app: ' + APP_VERSION; $('#v-ajustes').appendChild(v); }
render();
autoSync();
