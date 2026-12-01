// Importadores e categorização. Funções puras (testáveis no Node: node testes.js).
// Convenção interna: amount < 0 = saída/gasto; amount > 0 = entrada.
(function (root) {
  'use strict';

  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase().replace(/\s+/g, ' ').trim();

  // "1.234,56" | "1234.56" | "-50,00" | "R$ 12,30" | "1.500"
  function parseNum(s) {
    if (typeof s === 'number') return s;
    let t = String(s || '').replace(/R\$|\s/g, '');
    let neg = false;
    if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1); }
    if (t.endsWith('-')) { neg = true; t = t.slice(0, -1); }
    if (t.startsWith('-')) { neg = !neg; t = t.slice(1); }
    if (t.startsWith('+')) t = t.slice(1);
    const c = t.lastIndexOf(','), d = t.lastIndexOf('.');
    if (c >= 0 && d >= 0) t = c > d ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
    else if (c >= 0) t = t.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
    const n = parseFloat(t);
    if (isNaN(n)) return NaN;
    return Math.round((neg ? -n : n) * 100) / 100;
  }

  // dd/mm/yyyy | dd/mm/yy | yyyy-mm-dd | yyyymmdd[hhmmss...] -> 'YYYY-MM-DD'
  function parseDate(s) {
    s = String(s || '').trim();
    let m;
    if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return `${m[1]}-${m[2]}-${m[3]}`;
    if ((m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/))) return `${m[3]}-${m[2]}-${m[1]}`;
    if ((m = s.match(/^(\d{2})\/(\d{2})\/(\d{2})\b/))) return `20${m[3]}-${m[2]}-${m[1]}`;
    if ((m = s.match(/^(\d{4})(\d{2})(\d{2})/))) return `${m[1]}-${m[2]}-${m[3]}`;
    return null;
  }

  function splitCSVLine(line, sep) {
    const out = []; let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') q = false;
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === sep) { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    return out.map(x => x.trim());
  }

  function parseCSV(text) {
    const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim());
    if (!lines.length) return { header: [], rows: [] };
    const first = lines[0];
    const sep = (first.split(';').length > first.split(',').length) ? ';' : ',';
    const header = splitCSVLine(first, sep).map(norm);
    const rows = lines.slice(1).map(l => splitCSVLine(l, sep));
    return { header, rows };
  }

  // kind: 'conta' | 'cartao' (da fonte escolhida). Devolve {format, txs:[{date,desc,amount}], erros}
  function importCSV(text, kind) {
    const { header, rows } = parseCSV(text);
    const idx = (...names) => header.findIndex(h => names.some(n => h === n || h.startsWith(n)));
    const iDate = idx('DATA', 'DATE', 'DT');
    const iVal = idx('VALOR', 'AMOUNT', 'VALUE', 'QUANTIA');
    const iDesc = idx('DESCRICAO', 'TITLE', 'DESCRIPTION', 'HISTORICO', 'ESTABELECIMENTO', 'LANCAMENTO');
    const erros = [];
    if (iDate < 0 || iVal < 0 || iDesc < 0) return { format: 'csv?', txs: [], erros: ['Cabeçalho não reconhecido: ' + header.join(' | ')] };
    // Nubank fatura (date,title,amount): compra vem positiva -> gasto
    const nubankFatura = header[iDate] === 'DATE' && header[iDesc] === 'TITLE';
    const cardSign = nubankFatura || kind === 'cartao';
    const txs = [];
    rows.forEach((r, n) => {
      const date = parseDate(r[iDate]); let amount = parseNum(r[iVal]);
      if (!date || isNaN(amount)) { erros.push(`linha ${n + 2} ignorada`); return; }
      if (cardSign) amount = -amount;
      txs.push({ date, desc: r[iDesc] || '(sem descrição)', amount });
    });
    return { format: nubankFatura ? 'Nubank fatura (CSV)' : (header.includes('IDENTIFICADOR') ? 'Nubank conta (CSV)' : 'CSV'), txs, erros };
  }

  // OFX (SGML ou XML). O sinal do OFX já vem do ponto de vista da conta (débito negativo).
  function importOFX(text) {
    const tag = (blk, t) => { const m = blk.match(new RegExp('<' + t + '>([^<\\r\\n]*)', 'i')); return m ? m[1].trim() : ''; };
    const blocks = text.split(/<STMTTRN>/i).slice(1);
    const card = /<CREDITCARDMSGSRSV1>|<CCSTMTRS>/i.test(text);
    const txs = [], erros = [];
    blocks.forEach((b, n) => {
      const date = parseDate(tag(b, 'DTPOSTED'));
      const amount = parseNum(tag(b, 'TRNAMT'));
      const desc = tag(b, 'MEMO') || tag(b, 'NAME') || '(sem descrição)';
      if (!date || isNaN(amount)) { erros.push(`transação ${n + 1} ignorada`); return; }
      txs.push({ date, desc, amount });
    });
    return { format: card ? 'OFX cartão' : 'OFX conta', txs, erros };
  }

  // Linhas de texto (PDF de fatura/extrato). refYM = 'YYYY-MM' do vencimento, para datas sem ano.
  const SKIP = /SALDO|TOTAL|LIMITE|PAGAMENTO MINIMO|VENCIMENTO|ENCARGOS|JUROS DO ROTATIVO MAXIMO|CET\b|PROXIMA FATURA|FATURA ANTERIOR/;
  function importLines(lines, kind, refYM) {
    const [ry, rm] = (refYM || '').split('-').map(Number);
    const re = /^(\d{2})\/(\d{2})(?:\/(\d{2,4}))?\s+(.+?)\s+(-\s?)?(?:R\$\s*)?(-?[\d.]*\d,\d{2})\s*(-|D|C)?$/;
    const txs = [], erros = [];
    lines.forEach(raw => {
      const l = raw.replace(/\s+/g, ' ').trim();
      const m = l.match(re); if (!m) return;
      const desc = m[4].trim();
      if (SKIP.test(norm(desc))) return;
      const dd = +m[1], mm = +m[2];
      if (dd < 1 || dd > 31 || mm < 1 || mm > 12) return;
      let yy = m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : null;
      if (!yy) {
        if (!ry) { erros.push('Sem ano e sem mês de vencimento: ' + l); return; }
        yy = mm > rm ? ry - 1 : ry;
      }
      let v = parseNum(m[6]);
      const credit = !!m[5] || m[6].startsWith('-') || m[7] === '-' || m[7] === 'C';
      v = Math.abs(v);
      let amount;
      if (kind === 'cartao') amount = credit ? v : -v;            // fatura: valor positivo = compra
      else amount = (m[7] === 'D' || m[5] || m[6].startsWith('-') || m[7] === '-') ? -v : v;
      txs.push({ date: `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`, desc, amount });
    });
    return { format: 'PDF/texto', txs, erros };
  }

  // Agrupa itens de texto do pdf.js em linhas (por coordenada y)
  function pdfItemsToLines(items) {
    const rows = new Map();
    items.forEach(it => {
      if (!it.str || !it.str.trim()) return;
      const y = Math.round(it.transform[5] / 2) * 2;
      if (!rows.has(y)) rows.set(y, []);
      rows.get(y).push(it);
    });
    return [...rows.entries()].sort((a, b) => b[0] - a[0])
      .map(([, its]) => its.sort((a, b) => a.transform[4] - b.transform[4]).map(i => i.str.trim()).join(' '));
  }

  // ---------- Categorias ----------
  const CATS = ['Mercado', 'Alimentação fora', 'Transporte', 'Saúde', 'Casa e contas', 'Assinaturas',
    'Compras', 'Vestuário', 'Educação', 'Lazer', 'Impostos e tarifas', 'Pix e transferências a terceiros',
    'Outros', 'Receitas', 'Movimentação própria'];
  // "Movimentação própria" (pagamento de fatura, aplicação, transferência entre contas) não conta como gasto nem receita.
  const IGNORADA = 'Movimentação própria';

  const DEFAULT_RULES = [
    ['PAGAMENTO RECEBIDO', IGNORADA], ['PAGAMENTO DE FATURA', IGNORADA], ['PAGTO FATURA', IGNORADA],
    ['PAG FATURA', IGNORADA], ['PAGAMENTO FATURA', IGNORADA], ['FATURA CARTAO', IGNORADA], ['DAYCOVAL', IGNORADA],
    ['TRANSF ENTRE CONTAS', IGNORADA], ['TRANSFERENCIA ENTRE CONTAS', IGNORADA], ['APLICACAO', IGNORADA],
    ['RESGATE', IGNORADA], ['RDB', IGNORADA], ['CAIXINHA', IGNORADA], ['ESTORNO', 'Outros'],
    ['SUPERMERC', 'Mercado'], ['MERCADO', 'Mercado'], ['ATACAD', 'Mercado'], ['ASSAI', 'Mercado'], ['CARREFOUR', 'Mercado'],
    ['PAO DE ACUCAR', 'Mercado'], ['HORTIFRUTI', 'Mercado'], ['ACOUGUE', 'Mercado'], ['PADARIA', 'Mercado'], ['TENDA', 'Mercado'],
    ['IFOOD', 'Alimentação fora'], ['RESTAUR', 'Alimentação fora'], ['LANCH', 'Alimentação fora'], ['PIZZ', 'Alimentação fora'],
    ['BURGER', 'Alimentação fora'], ['MCDONALD', 'Alimentação fora'], ['CHURRASC', 'Alimentação fora'], ['SORVET', 'Alimentação fora'],
    ['CAFETERIA', 'Alimentação fora'], ['RAPPI', 'Alimentação fora'],
    ['POSTO', 'Transporte'], ['AUTO POSTO', 'Transporte'], ['SHELL', 'Transporte'], ['IPIRANGA', 'Transporte'], ['PETROBRAS', 'Transporte'],
    ['UBER', 'Transporte'], ['99APP', 'Transporte'], ['99 TECNOLOGIA', 'Transporte'], ['ESTACIONAMENTO', 'Transporte'],
    ['PEDAGIO', 'Transporte'], ['SEM PARAR', 'Transporte'], ['CONECTCAR', 'Transporte'], ['VELOE', 'Transporte'], ['AUTO PECAS', 'Transporte'],
    ['DROGA', 'Saúde'], ['FARMA', 'Saúde'], ['RAIA', 'Saúde'], ['PACHECO', 'Saúde'], ['HOSPITAL', 'Saúde'], ['CLINICA', 'Saúde'],
    ['LABORAT', 'Saúde'], ['UNIMED', 'Saúde'], ['ODONTO', 'Saúde'], ['ACADEMIA', 'Saúde'],
    ['ENERGISA', 'Casa e contas'], ['ELEKTRO', 'Casa e contas'], ['CPFL', 'Casa e contas'], ['SABESP', 'Casa e contas'],
    ['SAAE', 'Casa e contas'], ['VIVO', 'Casa e contas'], ['CLARO', 'Casa e contas'], ['TIM ', 'Casa e contas'],
    ['CONDOMIN', 'Casa e contas'], ['ALUGUEL', 'Casa e contas'], ['GAS ', 'Casa e contas'], ['LEROY', 'Casa e contas'],
    ['NETFLIX', 'Assinaturas'], ['SPOTIFY', 'Assinaturas'], ['AMAZON PRIME', 'Assinaturas'], ['PRIMEVIDEO', 'Assinaturas'],
    ['DISNEY', 'Assinaturas'], ['GLOBOPLAY', 'Assinaturas'], ['YOUTUBE', 'Assinaturas'], ['APPLE.COM', 'Assinaturas'],
    ['GOOGLE', 'Assinaturas'], ['ANTHROPIC', 'Assinaturas'], ['CLAUDE.AI', 'Assinaturas'], ['OPENAI', 'Assinaturas'], ['HBO', 'Assinaturas'],
    ['AMAZON', 'Compras'], ['AMAZONMKTPLC', 'Compras'], ['MERCADOLIVRE', 'Compras'], ['MERCADO LIVRE', 'Compras'], ['MERCADOPAGO', 'Compras'],
    ['SHOPEE', 'Compras'], ['MAGALU', 'Compras'], ['MAGAZINE LUIZA', 'Compras'], ['AMERICANAS', 'Compras'], ['ALIEXPRESS', 'Compras'],
    ['KABUM', 'Compras'], ['CASAS BAHIA', 'Compras'],
    ['RENNER', 'Vestuário'], ['RIACHUELO', 'Vestuário'], ['C&A', 'Vestuário'], ['ZARA', 'Vestuário'], ['CENTAURO', 'Vestuário'],
    ['NETSHOES', 'Vestuário'], ['SHEIN', 'Vestuário'], ['HERING', 'Vestuário'], ['CALCADOS', 'Vestuário'],
    ['ESCOLA', 'Educação'], ['COLEGIO', 'Educação'], ['FACULD', 'Educação'], ['CURSO', 'Educação'], ['LIVRARIA', 'Educação'],
    ['CINEMA', 'Lazer'], ['INGRESSO', 'Lazer'], ['HOTEL', 'Lazer'], ['AIRBNB', 'Lazer'], ['BOOKING', 'Lazer'], ['LATAM', 'Lazer'],
    ['GOL LINHAS', 'Lazer'], ['AZUL LINHAS', 'Lazer'], ['STEAM', 'Lazer'],
    ['IOF', 'Impostos e tarifas'], ['IPVA', 'Impostos e tarifas'], ['IPTU', 'Impostos e tarifas'], ['TARIFA', 'Impostos e tarifas'],
    ['ANUIDADE', 'Impostos e tarifas'], ['JUROS', 'Impostos e tarifas'], ['MULTA', 'Impostos e tarifas'], ['CESTA', 'Impostos e tarifas'],
    ['DARF', 'Impostos e tarifas'], ['DETRAN', 'Impostos e tarifas'],
    ['PIX ENVIADO', 'Pix e transferências a terceiros'], ['TRANSFERENCIA ENVIADA', 'Pix e transferências a terceiros'],
    ['TED ', 'Pix e transferências a terceiros'], ['TRANSF PIX', 'Pix e transferências a terceiros'],
  ];
  const INCOME_RULES = [['SALARIO', 'Receitas'], ['TRIBUNAL', 'Receitas'], ['TJSP', 'Receitas'], ['FAZENDA', 'Receitas'],
    ['RENDIMENTO', 'Receitas'], ['PIX RECEBIDO', 'Receitas'], ['TRANSFERENCIA RECEBIDA', 'Receitas'], ['REEMBOLSO', 'Receitas']];

  // Categorias do Pluggy (inglês) -> nossas
  const PLUGGY_MAP = [
    [/groceries|supermarket/i, 'Mercado'], [/restaurant|food delivery|eating/i, 'Alimentação fora'],
    [/gas station|fuel|taxi|ride|transport|parking|toll|vehicle/i, 'Transporte'],
    [/pharmac|health|hospital|clinic|dentist|gym|fitness/i, 'Saúde'],
    [/electricity|water|telecom|internet|mobile|rent|housing|utilities/i, 'Casa e contas'],
    [/streaming|digital services|subscription|software/i, 'Assinaturas'],
    [/shopping|online shopping|electronics|e-commerce/i, 'Compras'], [/clothing/i, 'Vestuário'],
    [/education|school|course|book/i, 'Educação'], [/leisure|entertainment|travel|airline|accommodation|games/i, 'Lazer'],
    [/tax|fee|interest|bank fees/i, 'Impostos e tarifas'],
    [/credit card payment|investment|same person transfer|proceeds/i, IGNORADA],
    [/salary|income|wage/i, 'Receitas'],
    [/transfer|pix|ted/i, 'Pix e transferências a terceiros'],
  ];

  // Regras: casa a palavra no início de uma "palavra" da descrição; vence a palavra mais longa.
  function categorize(desc, amount, userRules, extCategory) {
    const d = ' ' + norm(desc);
    const best = (rules) => {
      let hit = null;
      for (const [kw, cat] of rules) {
        const k = norm(kw); if (!k) continue;
        const i = d.indexOf(k);
        if (i > 0 && /[^A-Z0-9]/.test(d[i - 1]) && (!hit || k.length > hit.len)) hit = { cat, len: k.length };
      }
      return hit && hit.cat;
    };
    const u = best(userRules || []);
    if (u) return u;
    if (amount > 0) {
      const inc = best(DEFAULT_RULES.filter(r => r[1] === IGNORADA).concat(INCOME_RULES));
      return inc || 'Receitas';
    }
    const c = best(DEFAULT_RULES);
    if (c) return c;
    if (extCategory) for (const [re, cat] of PLUGGY_MAP) if (re.test(extCategory)) return cat;
    return 'Outros';
  }

  // id estável para evitar duplicar ao reimportar o mesmo arquivo
  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
  function withIds(txs, source) {
    const seen = {};
    return txs.map(t => {
      const k = [source, t.date, t.amount.toFixed(2), norm(t.desc)].join('|');
      seen[k] = (seen[k] || 0) + 1;
      return Object.assign({ id: 'f' + hash(k + '#' + seen[k]), source }, t);
    });
  }

  const api = { norm, parseNum, parseDate, parseCSV, importCSV, importOFX, importLines, pdfItemsToLines,
    categorize, withIds, CATS, IGNORADA, DEFAULT_RULES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.P = api;
})(this);
