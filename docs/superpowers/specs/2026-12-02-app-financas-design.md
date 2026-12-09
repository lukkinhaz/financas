# App de Finanças (PWA para iPhone) — Especificação

Data: 2026-12-02 · Status: desenho aprovado no chat, aguardando revisão deste documento

## 1. Objetivo

App pessoal e simples, usado no iPhone, para controlar as finanças:

- lançar gastos e entradas;
- cadastrar contas fixas e salário, que se repetem todo mês;
- registrar compras parceladas no cartão de crédito;
- definir limite mensal por categoria, com aviso;
- ver a previsão do saldo nos próximos 12 meses.

Os dados ficam **somente no aparelho**. Nenhum dado financeiro sai do iPhone, exceto quando o usuário exporta um backup.

## 2. Fora do escopo (versão 1)

- Mais de um cartão de crédito ou mais de uma conta bancária.
- Sincronização entre aparelhos ou nuvem.
- Estimativa de gastos variáveis na previsão (média ou limites). A previsão usa só o que está lançado.
- Data de fechamento da fatura: quem escolhe o mês da 1ª parcela é o usuário.
- Alterar uma única ocorrência de conta fixa: a alteração vale para a conta inteira.
- Relatórios, gráficos por categoria, exportação CSV.
- Senha ou login no app.

## 3. Plataforma

- PWA em HTML + CSS + JavaScript puro (ES modules), sem framework, sem etapa de build e sem dependências externas.
- Hospedagem: GitHub Pages, repositório público `financas` na conta `lukkinhaz` → `https://lukkinhaz.github.io/financas/`.
  O repositório contém só código; nenhum dado.
- Funciona sem internet depois da primeira abertura (service worker com cache dos arquivos do app).
- Alvo principal: iPhone, Safari, app instalado na Tela de Início (modo standalone). Também precisa funcionar em
  navegador de computador, para os testes.

## 4. Telas

Barra de abas fixa embaixo: **Início · Lançamentos · Previsão · Ajustes**, e um botão **+** grande que abre o
formulário de lançamento em qualquer aba.

### 4.1 Início

- **Saldo de hoje** em destaque (vermelho se negativo).
- Mês atual: total de entradas, total de gastos e a diferença.
- **Limites por categoria** (só as categorias de gasto com limite definido): barra "R$ X de R$ Y". Até 79% normal,
  de 80% a 100% amarela, acima de 100% vermelha.
- Avisos (faixas no topo, quando se aplicam):
  - app aberto fora do modo instalado → instruções para instalar (ver 9);
  - saldo inicial não definido → "Defina seu saldo inicial em Ajustes" (enquanto isso, o saldo parte de zero);
  - há dados e o último backup tem mais de 7 dias, ou nunca foi feito → "Faça um backup";
  - erro ao salvar ou dados recuperados de arquivo corrompido (ver 8).

### 4.2 Lançamentos

- Mês exibido (padrão: mês atual), com setas ‹ › para trocar de mês.
- Totais do mês no topo: entradas e gastos.
- Lista de todos os movimentos do mês (ver 6.1), do dia mais recente para o mais antigo, agrupada por dia. Cada linha
  mostra a descrição (ou o nome da categoria, se não houver descrição), a categoria e o valor: gasto em vermelho com
  "−", entrada em verde com "+". Há marcadores para "fixa" e para "parcela 2/3".
- Tocar num lançamento comum abre o formulário para editar ou excluir.
- Tocar numa parcela abre a compra no cartão inteira para editar ou excluir.
- Tocar numa ocorrência de conta fixa abre o cadastro da conta fixa.
- Excluir sempre pede confirmação, com texto específico: "Excluir este lançamento?", "Excluir a compra inteira
  (3 parcelas)?" ou "Excluir a conta fixa? Ela some de todos os meses".

### 4.3 Previsão

- **Dia a dia** (versão 1.1), no topo, com setas ‹ › para trocar de mês (abre no mês atual):
  - gráfico em degraus do saldo no fim de cada dia (regra 6.5), com a marca "hoje", o dia de menor saldo destacado
    (vermelho se negativo) e a linha do zero quando o saldo cruza o zero;
  - resumo: menor saldo (dia e valor), saldo de hoje (no mês atual) e saldo no fim do mês;
  - tocar ou arrastar no gráfico mostra o saldo do dia e as entradas e saídas dele;
  - dias antes da data do saldo inicial ficam em branco.
  O mesmo bloco aparece no detalhe de cada mês.
- 12 meses, começando no mês atual.
- Gráfico de barras (SVG, sem biblioteca) com o saldo no fim de cada mês. Barras negativas em vermelho.
- Tabela: mês, entradas, saídas, saldo no fim do mês.
- Tocar num mês mostra o detalhe: os movimentos daquele mês agrupados em contas fixas, parcelas do cartão e
  lançamentos.

### 4.4 Ajustes

- **Saldo inicial:** valor (pode ser negativo) e data ("saldo no início do dia"). A data não pode ser futura.
- **Contas fixas e salário:** lista com opções de adicionar, editar e excluir.
- **Categorias:** lista separada por tipo (gasto/entrada).
  - Dá para adicionar e renomear.
  - Limite mensal: definir ou remover, só para categorias de gasto.
  - Excluir só é permitido se a categoria não estiver em uso. Se estiver, aparece a mensagem "Categoria em uso em N
    itens" e nada é excluído.
- **Cartão de crédito:** dia de vencimento (1 a 31; padrão 10).
- **Backup:** Exportar, Importar e a data do último backup.
- **Como instalar no iPhone:** texto com o passo a passo.
- Versão do app.

### 4.5 Formulário de lançamento (botão +)

| Campo | Regra |
|---|---|
| Tipo | Gasto ou Entrada (padrão: Gasto) |
| Valor | Obrigatório, maior que zero. Teclado decimal; aceita "12,50", "1.234,56" e "12.5" |
| Data | Obrigatória (padrão: hoje). Pode ser no passado ou no futuro |
| Categoria | Obrigatória, entre as categorias do tipo escolhido |
| Descrição | Opcional |
| Forma de pagamento | Só para gasto: "Pix / débito / dinheiro" (padrão) ou "Cartão de crédito" |
| Compra parcelada | Só para gasto, nas duas formas de pagamento (versão 1.1) |
| Já paguei / Faltam | Só se parcelada: 0 a 59 / 0 a 60; total (soma) de 1 a 60 |
| Valor informado | Só se parcelada: "De cada parcela" (total = parcela × total de parcelas) ou "Total da compra" |
| Dia de vencimento das parcelas | Só se parcelada fora do cartão: 1 a 31 (padrão: dia da data da compra) |
| Mês | Rótulo conforme o caso: "Cai na fatura de" (cartão à vista), "1ª parcela em" (nenhuma paga), "Próxima parcela em" (há pagas e faltam), "Última parcela foi em" (todas pagas). Padrão: mês seguinte à data da compra; com parcelas já pagas, o próximo vencimento a partir de hoje |

- Gasto no cartão ou parcelado vira uma **compra parcelada** (ver 5); os demais viram **lançamento**.
- A 1ª parcela gravada é calculada pela regra 6.6. As parcelas "já pagas" ficam nos meses anteriores: aparecem no
  histórico e só mexem no saldo se caírem a partir da data do saldo inicial.
- Ao editar, "Já paguei" e "Faltam" são calculados pela data de hoje (regra 6.6).
- Ao editar, dá para trocar a forma de pagamento: o item muda de lista e mantém os mesmos dados.
- Erros aparecem no próprio campo, e o item não é salvo enquanto houver erro.

### 4.6 Formulário de conta fixa

| Campo | Regra |
|---|---|
| Tipo | Gasto ou Entrada |
| Descrição | Obrigatória (ex.: "Aluguel", "Salário") |
| Valor | Obrigatório, maior que zero |
| Categoria | Obrigatória, do tipo escolhido |
| Dia do mês | 1 a 31 |
| Início | Mês (padrão: mês atual) |
| Fim | Opcional; se informado, não pode ser antes do início |

## 5. Modelo de dados

Tudo fica salvo no `localStorage` do aparelho, na chave `financas.v1`, como um único JSON:

```json
{
  "versao": 1,
  "saldoInicial": { "valor": 250000, "data": "2026-12-01" },
  "cartao": { "diaVencimento": 10 },
  "categorias": [
    { "id": "mercado", "nome": "Mercado", "tipo": "gasto", "limite": 80000 }
  ],
  "lancamentos": [
    { "id": "…", "tipo": "gasto", "valor": 1250, "data": "2026-12-02", "categoriaId": "mercado", "descricao": "" }
  ],
  "comprasCartao": [
    { "id": "…", "valorTotal": 60000, "parcelas": 3, "primeiraParcela": "2027-01",
      "dataCompra": "2026-12-02", "categoriaId": "compras", "descricao": "Tênis",
      "forma": "cartao", "dia": null }
  ],
  "fixas": [
    { "id": "…", "tipo": "entrada", "descricao": "Salário", "valor": 500000, "categoriaId": "salario",
      "dia": 5, "inicio": "2026-12", "fim": null }
  ],
  "ultimoBackup": null
}
```

- **Valores:** inteiros em centavos, sempre maiores que zero (exceto o saldo inicial, que pode ser negativo ou zero).
- **Datas** no formato `AAAA-MM-DD`; **meses** no formato `AAAA-MM`. "Hoje" é a data local do aparelho.
- `saldoInicial` pode ser `null`; `limite` pode ser `null` (sem limite); `ultimoBackup` é `null` ou um carimbo ISO.
- `comprasCartao` guarda todas as compras parceladas (o nome da chave ficou da versão 1.0):
  - `forma` é `cartao` ou `outro`; `dia` (1 a 31) é obrigatório em `outro` e `null` em `cartao`;
  - `parcelas` vai de 1 a 60;
  - compras sem `forma` (dados e backups da versão 1.0) são lidas como `cartao`.
- **IDs:** gerados com `crypto.randomUUID()`, com alternativa quando a função não existir. As categorias padrão têm
  IDs fixos.
- **Categorias padrão:**
  - gasto: Mercado, Moradia, Contas da casa, Transporte, Alimentação fora, Saúde, Lazer, Compras, Outros;
  - entrada: Salário, Extra, Outros.

## 6. Regras de cálculo

Ficam todas num módulo puro (`js/calculos.js`), sem acesso a tela nem a armazenamento, e são testadas
automaticamente.

### 6.1 Movimentos

Movimento é a unidade usada em todos os cálculos:
`{ data, tipo, valor, categoriaId, descricao, origem, refId, parcela?, totalParcelas? }`, em que
`origem` ∈ `lancamento | fixa | parcela`.

`movimentos(dados, de, ate)` devolve todos os movimentos com data entre `de` e `ate`, inclusive:

1. **Lançamento:** vira um movimento na sua data.
2. **Conta fixa:** para cada mês M entre `inicio` e `fim` (ou sem fim), gera um movimento na data M + `dia`. Se o mês
   tiver menos dias que `dia`, usa o último dia do mês (ex.: dia 31 em fevereiro → 28 ou 29).
3. **Compra parcelada** (no cartão ou fora dele; ver 6.6 para o dia) com valor total T e n parcelas:
   - valor de cada parcela = `floor(T / n)`; a última parcela leva o resto: `T − floor(T / n) × (n − 1)`;
   - a parcela i (de 1 a n) cai no mês `primeiraParcela + (i − 1)`, no dia de vencimento do cartão (ou no último dia
     do mês, se ele tiver menos dias).
   - As datas das parcelas são calculadas na hora: se o dia de vencimento mudar em Ajustes, as parcelas mudam junto.

### 6.2 Saldo em uma data D

- **Com saldo inicial:** `saldoInicial.valor + Σ entradas − Σ gastos` dos movimentos com data entre
  `saldoInicial.data` e D, inclusive. O saldo inicial é o saldo **no início** do dia informado, por isso os movimentos
  desse dia contam. Movimentos anteriores à data do saldo inicial não afetam nenhum saldo.
- **Sem saldo inicial:** parte de 0 e considera todos os movimentos com data até D.
- **Saldo de hoje** = saldo na data de hoje.

### 6.3 Previsão de 12 meses

Para cada mês M, do mês atual até 11 meses à frente:

- entradas(M) e saídas(M) = soma dos movimentos com data em M que também sejam posteriores ou iguais à data do saldo
  inicial (se houver);
- saldoFim(M) = saldo no último dia de M (regra 6.2).

O mês atual inclui o mês inteiro, tanto os dias que já passaram quanto os que ainda vêm.

### 6.4 Limites por categoria

- **Uso no mês M** = soma dos gastos daquela categoria com data em M, de qualquer origem (lançamento, conta fixa ou
  parcela). Aqui a data do saldo inicial não importa.
- **Percentual** = uso ÷ limite.
- **Situação:** `ok` abaixo de 80%, `alerta` de 80% a 100%, `estourado` acima de 100%.

### 6.5 Saldo dia a dia

`saldoDiario(dados, mes)` devolve, para cada dia do mês, `{ data, saldo, entradas, saidas }`:
- `saldo` = saldo no fim do dia (regra 6.2), ou `null` antes da data do saldo inicial;
- o último dia do mês tem o mesmo saldo que `saldoFim` da previsão (6.3).

`menorDia(dias)` devolve o primeiro dia com o menor saldo, ignorando os dias sem saldo.

### 6.6 Parcelas já pagas

- **Dia das parcelas:** compra no cartão usa o vencimento do cartão; fora do cartão usa o `dia` da compra.
- **Situação na data de hoje:** pagas = parcelas com data **antes** de hoje; faltam = total − pagas.
  - O mês de referência é o da próxima parcela; se não faltar nenhuma, o da última.
- **1ª parcela a partir do formulário:**
  - se faltam > 0: mês de referência − pagas;
  - se faltam = 0: mês de referência − (pagas − 1).
- **Próximo vencimento a partir de hoje** (usado como padrão quando há parcelas já pagas): o mês atual, se o dia de
  vencimento deste mês ainda não passou (hoje conta); senão, o mês seguinte.

## 7. Backup

- **Exportar:** gera o arquivo `financas-backup-AAAA-MM-DD.json`, com os dados completos mais o campo `exportadoEm`.
  - No iPhone, usa `navigator.share({ files })` quando `navigator.canShare({ files })` permitir, o que abre o menu de
    compartilhar → "Salvar em Arquivos". Se não permitir, baixa o arquivo por link.
  - `ultimoBackup` é atualizado quando o compartilhamento termina, ou logo após o download. Se o usuário cancelar o
    compartilhamento, nada muda.
- **Importar:** campo de arquivo (`.json`).
  - O arquivo é validado por completo: estrutura, tipos, centavos inteiros, datas válidas e categorias referenciadas
    existentes.
  - Se for válido, o app mostra um resumo (quantos lançamentos, compras, contas fixas e categorias) e pede confirmação
    para **substituir todos os dados atuais**.
  - Se for inválido, mostra o motivo e não altera nada.
- **Lembrete:** aviso no Início quando há dados e o último backup tem mais de 7 dias, ou nunca foi feito.

## 8. Armazenamento e erros

- O JSON inteiro é salvo a cada alteração.
  - Se a gravação falhar (cota cheia ou armazenamento indisponível), a mudança continua na memória e aparece a faixa
    vermelha "Não foi possível salvar. Exporte um backup agora."
- Na abertura, o app pede armazenamento persistente com `navigator.storage.persist()`, se a função existir.
- Na leitura, se o JSON for inválido ou de versão desconhecida:
  - o texto original é copiado para a chave `financas.v1.corrompido.<carimbo>`;
  - o app começa vazio e mostra aviso oferecendo importar um backup.
  - Nada é apagado.

## 9. Instalação e funcionamento offline

- `manifest.webmanifest`:
  - `name` "Minhas Finanças" e `short_name` "Finanças";
  - `display` standalone, com `start_url` e `scope` "./";
  - cores de tema e de fundo;
  - ícones de 192 e 512 px.
- No `index.html`:
  - `apple-touch-icon` de 180×180;
  - metas `apple-mobile-web-app-capable` e `apple-mobile-web-app-status-bar-style`;
  - `viewport-fit=cover` e margens de área segura (`env(safe-area-inset-*)`).
- `sw.js`:
  - cache primeiro, para todos os arquivos do app;
  - o nome do cache tem versão, e ao trocar de versão os caches antigos são apagados;
  - uma versão nova passa a valer na abertura seguinte do app.
- Detecção do modo instalado: `navigator.standalone` (iOS) ou `matchMedia('(display-mode: standalone)')`.
  - Fora do modo instalado, aparece a faixa: "Para seus dados ficarem guardados, instale: Compartilhar → Adicionar à
    Tela de Início, e abra sempre pelo ícone. O que você lançar aqui no Safari fica separado do app instalado."

## 10. Interface

- Tudo em português do Brasil.
  - Valores com `Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })`.
  - Datas no formato dd/mm/aaaa e meses no formato "dez/2026".
- Tema claro e escuro, de acordo com o sistema.
- Área de toque de pelo menos 44 px e campos com fonte de pelo menos 16 px (evita o zoom automático do iOS).
- Fonte do sistema. Nenhum recurso externo (fontes, CDN), para funcionar offline.

## 11. Estrutura de arquivos

```
index.html
manifest.webmanifest
sw.js
css/style.css
js/app.js          inicialização, abas, troca de telas, avisos
js/telas/*.js      inicio, lancamentos, previsao, ajustes, formularios
js/calculos.js     regras puras da seção 6
js/dados.js        padrões, carregar/salvar, validação, importar/exportar
js/formato.js      moeda, datas, meses, leitura de valores digitados
icons/             icon-180.png, icon-192.png, icon-512.png
tests/*.test.js    testes com node --test
docs/              esta especificação e o plano
```

## 12. Testes

- **Automáticos** (`node --test`):
  - `calculos.js`:
    - conta fixa no dia 31 em fevereiro e em meses de 30 dias;
    - início e fim da conta fixa;
    - parcelas com resto de centavos;
    - parcela no dia de vencimento, inclusive com dia de vencimento 31;
    - saldo com e sem saldo inicial;
    - movimento no próprio dia do saldo inicial e antes dele;
    - previsão de 12 meses virando o ano;
    - limites em 79%, 80%, 100% e 101%.
  - `formato.js`:
    - leitura de "1.234,56", "12,5", "12.5" e "0,99";
    - recusa de vazio, zero, negativo e texto.
  - `dados.js`:
    - validação da importação (arquivo válido e cada tipo de erro);
    - recuperação de JSON corrompido;
    - criação dos dados padrão.
- **Manuais** (navegador do computador em 375×812):
  - cada tela;
  - criar, editar e excluir lançamento, compra parcelada e conta fixa;
  - limites com alerta;
  - previsão;
  - exportar e importar backup;
  - funcionamento sem internet;
  - console sem erros.
- **No iPhone (feito pelo usuário):**
  - instalar pela Tela de Início;
  - lançar;
  - fechar e reabrir;
  - exportar backup.

## 13. Critérios de pronto

- Todos os testes automáticos passando.
- Fluxos manuais da seção 12 conferidos em tamanho de iPhone, sem erros no console.
- Publicado em `https://lukkinhaz.github.io/financas/` (após o OK do usuário) e abrindo nesse endereço.

## 14. Versão 1.2: novo visual e "quanto vai sobrar" (09/12/2026)

Telas de exemplo aprovadas pelo usuário no chat. Os dados continuam só no aparelho; os backups da versão 1.1
continuam sendo aceitos.

### 14.1 Visual e navegação

- Paleta violeta (gradiente `#4F46E5 → #7C4DFF → #C26BE0`), cartões brancos arredondados com sombra suave, tema
  escuro pelo sistema. Fonte do sistema, nenhum recurso externo.
- Barra de baixo: **Início · Lançamentos · ( + ) · Cartão · Previsão**. O **+** fica no centro, em destaque.
- **Ajustes** sai da barra e vai para a engrenagem no topo; em Ajustes, a seta volta para a aba anterior.
- Cada categoria padrão tem ícone e cor próprios (`js/telas/icones.js`); categorias criadas pelo usuário usam a
  inicial do nome e uma cor fixa escolhida pelo id.
- Animação curta de entrada só ao trocar de aba (respeita "reduzir movimento" do sistema).

### 14.2 Telas

- **Início:** saldo de hoje em destaque com a previsão para o fim do mês (com a estimativa, regra 14.3) e a linha do
  saldo dia a dia; entradas e saídas do mês; **"Vence nos próximos 7 dias"** (contas fixas de gasto, parcelas fora do
  cartão e a fatura do cartão agrupada por data); gastos do mês por categoria (rosca, 4 maiores + "Demais");
  limites do mês. Tocar no saldo abre a Previsão; tocar na fatura abre o Cartão naquele mês.
- **Lançar:** tipo (Gasto · Entrada · Fixa, que abre o formulário de conta fixa), valor grande no topo, **atalhos dos
  últimos 3 lançamentos** do mesmo tipo (preenchem valor, categoria e descrição), **grade de categorias com ícones**,
  data, descrição, "Como pagou" e a chave **Parcelar**. As regras do formulário (4.5 e 6.6) não mudaram.
- **Cartão:** cartão com o limite usado e disponível (se o limite estiver informado), fatura do mês escolhido
  (Anterior · Próxima · Seguinte, ou tocando nas barras), barras das 6 faturas seguintes e as compras da fatura com a
  parcela (ex.: 4/10). "Próxima" = mês do próximo vencimento a partir de hoje.
- **Previsão:** barras da **sobra** dos próximos 6 meses (tocar escolhe o mês), destaque "Neste mês / Em <mês> vai
  sobrar (ou faltar)", aviso do primeiro mês com saldo negativo (ou, se não houver, com sobra negativa), a conta
  "Como chegamos nesse valor", o gráfico Dia a dia (só o lançado) e o saldo previsto mês a mês (12 meses).

### 14.3 Regras novas (`js/projecao.js`, testadas em `tests/projecao.test.js`)

- **Média do dia a dia:** soma dos **gastos lançados à mão** (não conta contas fixas nem parcelas) dos até 3 meses
  completos antes do mês atual, a partir do mês do primeiro lançamento, dividida pelo número desses meses. Sem nenhum
  mês completo, não há média (estimativa 0 e aviso "sem histórico").
- **Estimativa mensal** (Ajustes → Previsão → Gastos do dia a dia): `auto` (média), `fixo` (valor informado) ou
  `nenhum`.
- **Estimativa do mês** = estimativa mensal − gastos já lançados no mês, nunca menos que zero.
- **Sobra do mês** (mês inteiro) = entradas − contas fixas − fatura do cartão − outras parcelas − gastos lançados −
  estimativa do mês.
- **Saldo previsto no fim do mês** = saldo no fim do mês (regra 6.2) − soma das estimativas do mês atual até ele.
- **Limite usado do cartão** = soma das parcelas no cartão com vencimento de hoje em diante.

### 14.4 Dados

Campos novos, opcionais (dados e backups antigos sem eles continuam válidos):
- `cartao.limite`: centavos (> 0) ou `null`;
- `estimativa`: `{ "modo": "auto" | "fixo" | "nenhum", "valor": centavos ou null }` (valor só no modo `fixo`).

A versão dos dados continua `1`. A versão 1.1 do app, se abrir um backup da 1.2, ignora esses campos.

### 14.5 Fora desta versão

Marcar conta como paga, data de fechamento da fatura, mais de um cartão ou conta, alterar um único mês de uma conta
fixa, relatórios e metas, bloqueio por senha.
## 15. Versão 1.3: "Buscar do banco" (Open Finance via Pluggy, 09/12/2026)

Traz as transações da conta corrente e do cartão sem digitar. O usuário revisa antes de qualquer coisa entrar.

### 15.1 Arquitetura

```
app (iPhone) ──código de acesso──▶ servidor (Cloudflare Worker, pasta servidor/) ──chaves──▶ Pluggy ──▶ Meu Pluggy ──▶ bancos
```

- As chaves da Pluggy (Client ID/Secret) e os ids das conexões ficam só como segredos do Worker. O app nunca as vê.
- O app fala com o servidor com um **código de acesso** (mínimo 12 caracteres), guardado só no aparelho, na chave
  `financas.banco` do localStorage, **fora dos dados** (não vai para o backup).
- Depois de 10 códigos errados em 10 minutos, o endereço IP fica bloqueado por 15 minutos (contador exato num
  Durable Object por IP; o limitador nativo da Cloudflare é aproximado e não bloqueou nos testes).
- O servidor só aceita chamadas das origens em `ORIGENS` (CORS), compara o código em tempo constante, responde com
  `Cache-Control: no-store` e não registra transações. Busca no máximo 90 dias.
- O service worker não intercepta chamadas a outras origens (o servidor vai sempre direto para a rede).
- Passo a passo de instalação e manutenção: `servidor/LEIAME.md`.

### 15.2 Conversão (servidor, `servidor/pluggy.js`)

- Conta (`BANK`): `DEBIT` = gasto, `CREDIT` = entrada (sem `type`, vale o sinal). Cartão (`CREDIT`): valor positivo =
  compra, negativo = pagamento/estorno (regra documentada pela Pluggy; o `type` não é usado no cartão).
- Datas em UTC viram data de Brasília (UTC−3); meia-noite UTC exata é tratada como "só a data".
- Mês da fatura: o vencimento da fatura (`billId` → `/bills`); senão, a regra de fechamento da conta
  (`balanceCloseDate`/`balanceDueDate`; compra no dia do fechamento vai para a seguinte); senão o app usa o próximo
  vencimento do cartão a partir da data.
- Compra parcelada ganha um `idCompra` (resumo SHA-256 de conta + data da compra + nº de parcelas + descrição sem
  "parc n/N"), igual em todas as parcelas.

### 15.3 Revisão e importação (app, `js/banco.js`, testado em `tests/banco.test.js`)

- Some da lista: o que já foi importado ou descartado (ids guardados) e parcelas de compra que o app já tem (mesmo
  `idCompra`, ou compra no cartão com mesma descrição, mesmo nº de parcelas e parcela no mesmo mês).
- Vem desmarcado, com o motivo: pendente (não pode marcar; volta quando o banco confirmar), crédito no cartão,
  pagamento de fatura na conta, transferência entre contas/investimento, parece uma conta fixa cadastrada (mesmo
  tipo, valor ±5% ou R$ 1, dia ±5) e parece lançado à mão (mesmo valor, ±3 dias; cada lançamento casa uma vez só).
- Categoria sugerida: a já usada para a mesma descrição; senão palavras-chave na descrição e na categoria da Pluggy;
  senão "Outros".
- Conta → lançamento. Cartão → compra no cartão com **todas** as parcelas (1ª parcela = mês da fatura − (n − 1)),
  sem a marca "parc n/N" no nome.
- Busca a partir de 7 dias antes da última busca (pega o que o banco confirmou atrasado); na primeira vez, 30 dias.

### 15.4 Dados

Campos novos, opcionais (dados e backups antigos continuam válidos):
- `banco`: `{ "importados": [ids], "compras": [idCompra], "ultimaBusca": ISO ou null }` (até 3000 ids cada);
- `importado: true` em lançamentos e compras que vieram do banco (mantido ao editar).

### 15.5 Fora desta versão

Conectar bancos de dentro do app (é pelo Meu Pluggy), busca automática em segundo plano, mais de um cartão separado
no app, conciliar a fatura fechada com as compras lançadas.

## 16. Versão 1.4: conferir com o banco e limite do cartão (09/12/2026)

**Regra principal:** o lançamento feito à mão é o principal; o banco serve para confirmar que o valor entrou ou saiu.

- **Par:** mesmo tipo e mesmo número de parcelas, valor com diferença de até R$ 1 ou 5% (o que for maior) e data com até 5 dias de distância. Entre vários candidatos, ganha o mais próximo em valor e data; uma palavra de 4+ letras em comum na descrição desempata.
- **Na busca:** o movimento do banco que forma par com um lançamento seu aparece em "Confirmam o que você lançou". Ao salvar, o seu fica com descrição e categoria e recebe valor, data e parcelas do banco, marcado `confirmado: true` (✓ na lista). Desligar o item faz o do banco entrar como novo. Par com conta fixa conta como confirmado e não cria nada. Item novo desligado é descartado e não volta.
- **Conferir com o banco** (Ajustes → Banco, ou o aviso "em dobro" no Início): lista os repetidos que já existem (seu + importado) com "Juntar", "São diferentes" (não sugere de novo; chave em `banco.diferentes`) e "Juntar todos". Também lista "Ainda não apareceu no banco": seus lançamentos de 5 a 35 dias atrás sem confirmação e sem par, só depois de alguma busca.
- **Cartão:** compras parceladas entram com todas as parcelas (1ª parcela = mês da fatura − (parcela − 1)). O servidor devolve `cartoes` em /transacoes: nome, limite, disponível, fatura atual e vencimento (centavos). Ficam em `banco.cartoes` (máx. 5) e `banco.cartoesEm`. Com um cartão só, o app usa o limite do banco e o dia de vencimento do banco; a tela Cartão mostra "Disponível" e "segundo o banco · data e hora".
- **Dados:** `confirmado` em lançamentos e compras; `banco.diferentes`, `banco.cartoes`, `banco.cartoesEm`. Mesma `versao: 1` (campos novos são opcionais).

## 17. Versão 1.4.1: saldo pelo banco, fatura certa e atualização automática (09/12/2026)

- **Atualização:** o service worker baixa os arquivos sem o cache do navegador (`cache: 'reload'`), é registrado depois do `load` com `updateViaCache: 'none'`, procura versão nova ao abrir e ao voltar para o app, e a página recarrega sozinha quando a versão nova assume (espera a folha aberta fechar).
- **Saldo:** o servidor devolve `contas` ({ nome, saldo }) das contas correntes. Se a busca foi hoje e o saldo do app difere, o Início mostra "Seu saldo no banco é X, e no app está Y" com "Acertar pelo banco", que muda só o saldo inicial (sem saldo inicial, cria um a partir de hoje).
- **Fatura do mês certo:** sem data de fechamento da Pluggy, o servidor descobre a regra (dia de fechamento e deslocamento) pelas transações que já têm fatura, preferindo fechar 7 dias antes do vencimento. Compra pendente vai no mínimo para a fatura aberta.
- **Compras pendentes no cartão** entram (à vista com `pendente: true`; parceladas reconhecidas pelo id da compra). Quando o banco confirma, a compra é atualizada sem duplicar e sem perguntar.
- **Faturas fechadas:** o servidor manda o total das últimas 6 (`faturas: [{ mes, total, pagaEm? }]`). `pagaEm` = pagamento no cartão do mesmo valor nos 20 dias antes do vencimento. Fatura paga antes do vencimento (no mesmo mês) sai da conta no dia do pagamento; a tela Cartão mostra "PAGA" e o total fechado no banco quando difere.
- O `fatura` do resumo do cartão é o saldo devedor total (inclui parcelas futuras); não é mostrado como fatura.

## 18. Versão 1.5.0: "Acertar tudo com o banco" e parcelas pagas por Pix (09/12/2026)

**Regra:** o banco vale para o que já aconteceu; o app vale para o que ainda vai vencer (parcelas, fixas, entradas previstas).

- **Parcelas fora do cartão** (ex.: dívida com uma pessoa paga por Pix em parcelas): um Pix de saída na conta confirma a parcela em aberto mais parecida (valor a até 5% ou R$ 1; até 5 dias da data prevista, ou 10 se uma palavra do nome bate). A parcela ganha `pagamentos: [{ mes, data, valor }]` e passa a contar na data e no valor do Pix. Na revisão aparece em "Confirmam o que você lançou"; no "Conferir", repetidos já importados viram par "Sua parcela" (Juntar = marca paga e apaga o importado). Parcelas previstas há 5–35 dias sem Pix aparecem em "Ainda não apareceu no banco".
- **Acertar tudo com o banco** (Ajustes → Banco, e no aviso de saldo do Início): busca os últimos 90 dias e, numa cópia, (1) guarda limite do cartão e saldo da conta, (2) junta os repetidos, (3) importa o que falta, confirmando o que bate com lançamentos, parcelas e fixas (o resto entra com a categoria sugerida ou "Outros"), (4) deixa o saldo de hoje igual ao do banco. Mostra o resumo antes; ao confirmar, guarda os dados de antes em `financas.antes-do-acerto` e oferece "Desfazer o último acerto" em Ajustes.

## 19. Versão 1.5.1: "Recomeçar só com o banco" (09/12/2026)

Ajustes → Banco → "Recomeçar só com o banco": busca os últimos 90 dias e, numa cópia, apaga todos os lançamentos e compras (os do usuário e os importados antes), zera a memória de importação, traz de novo tudo do banco (categoria sugerida ou "Outros"; compras do cartão com todas as parcelas) e põe o saldo inicial no primeiro dia buscado com o valor que deixa o saldo de hoje igual ao do banco. Categorias, cartão e previsão ficam; contas fixas ficam por padrão (opção para apagar). Mostra o resumo antes, guarda a cópia de antes e o "Desfazer" de Ajustes → Banco volta tudo.

## 20. Versão 1.5.3: "Apagar todos os dados" (09/12/2026)

Ajustes → Apagar dados → "Apagar todos os dados": depois de confirmar, guarda a cópia de antes (`financas.antes-do-acerto`) e troca os dados pelo padrão (app como novo). A conexão com o banco, que fica numa chave separada, continua. O "Desfazer a última mudança grande" foi para essa seção e vale para apagar tudo, acerto e recomeço.
