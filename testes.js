// node testes.js — confere importadores e categorização
const P = require('./parsers.js');
let ok = 0, fail = 0;
const eq = (a, b, msg) => { const A = JSON.stringify(a), B = JSON.stringify(b); if (A === B) ok++; else { fail++; console.log('FALHOU:', msg, '\n  obtido  ', A, '\n  esperado', B); } };

// números e datas
eq(P.parseNum('1.234,56'), 1234.56, 'num BR'); eq(P.parseNum('-50.00'), -50, 'num ponto');
eq(P.parseNum('R$ 12,30'), 12.3, 'num R$'); eq(P.parseNum('1.500'), 1500, 'milhar'); eq(P.parseNum('35,90-'), -35.9, 'menos no fim');
eq(P.parseDate('05/11/2026'), '2026-11-05', 'data BR'); eq(P.parseDate('20261105120000[-3:BRT]'), '2026-11-05', 'data OFX');

// Nubank conta (CSV)
let r = P.importCSV('Data,Valor,Identificador,Descrição\n01/11/2026,-120.50,abc,Compra no débito - SUPERMERCADO BOM PRECO\n02/11/2026,5000.00,def,Transferência recebida pelo Pix - FULANO\n03/11/2026,-1500.00,ghi,Pagamento de fatura', 'conta');
eq(r.txs.map(t => t.amount), [-120.5, 5000, -1500], 'nubank conta valores');
eq(r.format, 'Nubank conta (CSV)', 'nubank conta formato');

// Nubank fatura (CSV): compra positiva vira gasto
r = P.importCSV('date,title,amount\n2026-11-03,Posto Trevo,250.00\n2026-11-04,Netflix.Com,55.90\n2026-11-10,Pagamento recebido,-1800.00\n2026-11-12,Amazon Marketplace - Parcela 2/5,99.80', 'cartao');
eq(r.txs.map(t => t.amount), [-250, -55.9, 1800, -99.8], 'nubank fatura valores');
eq(r.txs.map(t => P.categorize(t.desc, t.amount, [])), ['Transporte', 'Assinaturas', 'Movimentação própria', 'Compras'], 'nubank fatura categorias');

// Bradesco OFX (SGML, sem tags de fechamento)
r = P.importOFX(`OFXHEADER:100\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261105<TRNAMT>-89,90<MEMO>DROGASIL 123
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261106<TRNAMT>-2300.00<MEMO>PAGTO FATURA DAYCOVAL
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261107<TRNAMT>8500.00<MEMO>CRED SALARIO TRIBUNAL JUSTICA
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`);
eq(r.txs.map(t => [t.date, t.amount]), [['2026-11-05', -89.9], ['2026-11-06', -2300], ['2026-11-07', 8500]], 'ofx');
eq(r.txs.map(t => P.categorize(t.desc, t.amount, [])), ['Saúde', 'Movimentação própria', 'Receitas'], 'ofx categorias');

// Daycoval fatura (linhas de PDF, sem ano; vencimento 01/2027 -> compras de dezembro são 2026)
r = P.importLines(['15/12 MERCADOLIVRE*LOJA 03/10 129,90', '20/12 AUTO POSTO ANDRADINA R$ 300,00', '02/01 IFOOD *RESTAURANTE 45,50',
  '05/01 PAGAMENTO RECEBIDO 2.100,00 -', '28/12 ESTORNO COMPRA -30,00', 'TOTAL DA FATURA 3.000,00', 'Saldo anterior 10/12 1.000,00'], 'cartao', '2027-01');
eq(r.txs.map(t => [t.date, t.amount]), [['2026-12-15', -129.9], ['2026-12-20', -300], ['2027-01-02', -45.5], ['2027-01-05', 2100], ['2026-12-28', 30]], 'daycoval linhas');
eq(r.txs.map(t => P.categorize(t.desc, t.amount, [])), ['Compras', 'Transporte', 'Alimentação fora', 'Movimentação própria', 'Receitas'], 'daycoval categorias (estorno vira Outros no app)');

// regra do usuário vence; palavra mais longa vence
eq(P.categorize('MERCADOLIVRE*X', -10, []), 'Compras', 'mais longa');
eq(P.categorize('POSTO TREVO', -10, [['POSTO TREVO', 'Lazer']]), 'Lazer', 'regra do usuário');
eq(P.categorize('xyz', -10, [], 'Gas stations'), 'Transporte', 'categoria Pluggy');
eq(P.categorize('BATIMENTO', -10, []), 'Outros', 'sem casar no meio da palavra');

// reimportar o mesmo arquivo não duplica; compras iguais no mesmo dia ficam as duas
const a = P.withIds([{ date: '2026-11-01', desc: 'CAFE', amount: -5 }, { date: '2026-11-01', desc: 'CAFE', amount: -5 }], 'x');
const b = P.withIds([{ date: '2026-11-01', desc: 'CAFE', amount: -5 }, { date: '2026-11-01', desc: 'CAFE', amount: -5 }], 'x');
eq(a.map(t => t.id), b.map(t => t.id), 'ids estáveis'); eq(a[0].id !== a[1].id, true, 'ids distintos');

console.log(`${ok} ok, ${fail} falha(s)`); process.exit(fail ? 1 : 0);
