# Finanças — app pessoal de controle de gastos (Android)

App web instalável (PWA). Os dados ficam **só no celular**: lançamentos, regras, orçamentos e as chaves do Pluggy. Não existe servidor próprio.

## Telas
- **Resumo:** gastos, entradas e saldo do mês; gasto por categoria com orçamento, média dos 3 meses anteriores e alerta (80%, estouro e projeção "no ritmo atual"); total por conta/cartão; 5 maiores gastos.
- **Lançamentos:** lista do mês com busca e filtro. Toque num lançamento para mudar a categoria; marque "Criar regra" para o app aprender e recategorizar os parecidos. O botão **+** cria um lançamento manual (dinheiro em espécie, por exemplo).
- **Sincronizar:** puxa as transações das contas e cartões pelo Meu Pluggy, ou importa um arquivo.
- **Ajustes:** orçamento por categoria, regras, contas, chaves do Pluggy e backup.

Pagamento de fatura, aplicação/resgate e transferência entre contas próprias entram como **"Movimentação própria"** e não contam como gasto, para a mesma despesa não ser contada duas vezes (no cartão e no pagamento da fatura). Para Pix entre as suas contas, crie uma regra com o seu nome → "Movimentação própria".

## Conexão automática (Meu Pluggy — gratuito para uso pessoal)
1. Crie a conta em https://meu.pluggy.ai e conecte **Nubank, Bradesco e Daycoval** (3 das 5 conexões gratuitas). A autorização é feita no app de cada banco; a senha não passa por este app.
2. No Dashboard do Pluggy (https://dashboard.pluggy.ai), abra a aplicação de demonstração e conecte os itens do Meu Pluggy. Anote o **Item ID** de cada banco. O guia oficial está em https://meu.pluggy.ai/api-guide.
3. Copie o **Client ID** e o **Client Secret** dessa aplicação.
4. No app, vá em **Ajustes → Meu Pluggy**, cole os três dados (os Item IDs, um por linha) e salve.
5. Em **Sincronizar**, toque em "Sincronizar agora". Na primeira vez são trazidos 12 meses. O Meu Pluggy atualiza os dados dos bancos a cada 24 h.

**Confira na primeira sincronização:** se as compras do cartão aparecerem como entrada (verde), marque "inverter sinal" naquele cartão em Ajustes → Contas e cartões. A documentação do Pluggy não define com clareza o sinal dos lançamentos de cartão.

## Importação de arquivo (alternativa, sem Pluggy)
- **Nubank conta:** no app do Nubank, Extrato → exportar (CSV).
- **Nubank cartão:** Fatura → exportar fatura (CSV).
- **Bradesco:** internet banking no computador → Extrato → salvar em **OFX**.
- **Daycoval cartão:** PDF da fatura. Informe o mês de vencimento para o app deduzir o ano das compras. Esse leitor é genérico e foi feito sem uma fatura real; se ele não reconhecer as linhas, me mande uma fatura de exemplo (pode apagar os dados pessoais) para eu ajustar.

Reimportar o mesmo arquivo não duplica lançamentos.

## Backup
Ajustes → Exportar backup (JSON). Faça backup de vez em quando: se você limpar os dados do navegador, os lançamentos são apagados.

## Para desenvolver
- Testes: `node testes.js`
- Rodar no PC: `python -m http.server 8765` nesta pasta e abrir http://localhost:8765
- Ao alterar os arquivos, suba a versão `V` em `sw.js` para o celular baixar a nova versão.
