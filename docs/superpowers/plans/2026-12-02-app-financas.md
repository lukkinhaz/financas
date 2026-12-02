# App de Finanças (PWA para iPhone) — Plano de construção

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Construir o PWA de finanças descrito em `docs/superpowers/specs/2026-12-02-app-financas-design.md`.

**Architecture:** Arquivos estáticos (HTML, CSS e JS em módulos ES), sem build.
- **Lógica pura:** `js/datas.js`, `js/formato.js`, `js/calculos.js` e `js/dados.js`, testados com `node --test`.
- **Telas:** `js/telas/*.js` montam o DOM com o helper `h()` de `js/ui.js` e nunca usam `innerHTML` com texto do
  usuário.
- **Estado:** `js/app.js` guarda o estado, salva no `localStorage` a cada alteração e redesenha a tela.

**Tech Stack:** HTML5, CSS, JavaScript (ES2022, módulos), Service Worker, Node 24 (`node --test`) só para testes,
Python 3 + Pillow só para gerar os ícones, GitHub Pages.

## Global Constraints

- Sem dependências externas em tempo de execução; nenhum recurso de CDN ou fonte externa.
- Valores sempre em centavos inteiros; datas `AAAA-MM-DD`; meses `AAAA-MM`; "hoje" = data local do aparelho.
- Chave do `localStorage`: `financas.v1`; `versao: 1`.
- Textos da interface em português do Brasil; moeda via `Intl.NumberFormat('pt-BR', {style:'currency', currency:'BRL'})`.
- Campos com fonte ≥ 16 px; alvos de toque ≥ 44 px; tema claro/escuro pelo sistema; margens de área segura.
- Parcelas: 1 a 24. Dia de conta fixa e de vencimento: 1 a 31 (limitado ao último dia do mês).
- Limite: `ok` < 80%, `alerta` 80–100%, `estourado` > 100%.
- Backup: arquivo `financas-backup-AAAA-MM-DD.json`; lembrete com mais de 7 dias.
- Nada de dados pessoais, nomes de empresa ou caminhos locais nos arquivos do repositório (ele será público).

## Estrutura de arquivos

| Arquivo | Responsabilidade |
|---|---|
| `package.json` | `"type": "module"` e script `test` |
| `.gitignore` | ignora `.claude/` e `node_modules/` |
| `js/datas.js` | aritmética de datas e meses (pura) |
| `js/formato.js` | formatação e leitura de valores e datas (pura) |
| `js/calculos.js` | movimentos, saldo, previsão e limites (pura) |
| `js/dados.js` | padrões, validação, carregar/salvar, backup (pura; recebe o `storage`) |
| `js/ui.js` | `h()`, folha inferior (`<dialog>`), confirmação |
| `js/backup.js` | exportar (compartilhar/baixar) e ler arquivo escolhido (navegador) |
| `js/app.js` | estado, abas, avisos, registro do service worker |
| `js/telas/inicio.js` | tela Início |
| `js/telas/lancamentos.js` | tela Lançamentos |
| `js/telas/previsao.js` | tela Previsão (gráfico SVG + tabela + detalhe) |
| `js/telas/ajustes.js` | tela Ajustes |
| `js/telas/formularios.js` | formulários: lançamento/compra, conta fixa, categoria, saldo inicial, cartão |
| `index.html`, `css/style.css` | estrutura e visual |
| `manifest.webmanifest`, `sw.js`, `icons/*.png` | instalação e offline |
| `ferramentas/gerar_icones.py` | gera os PNG dos ícones |
| `tests/*.test.js` | testes automáticos |

---

### Task 1: Base do projeto, datas e formato

**Files:**
- Create: `package.json`, `.gitignore`, `js/datas.js`, `js/formato.js`
- Test: `tests/datas.test.js`, `tests/formato.test.js`

**Interfaces (Produces):**
- `datas.js`:
  - `hojeLocal(d = new Date()): string`
  - `mesDe(data): string`
  - `somarMeses(mes, n): string`
  - `ultimoDia(mes): number`
  - `dataNoMes(mes, dia): string`
  - `inicioDoMes(mes): string`
  - `fimDoMes(mes): string`
  - `dataValida(s): boolean`
  - `mesValido(s): boolean`
- `formato.js`:
  - `lerValor(texto, { aceitarZeroENegativo = false } = {}): number | null`
  - `formatarMoeda(centavos): string`
  - `valorParaCampo(centavos): string`
  - `formatarData(data): string`
  - `formatarMes(mes): string`
  - `formatarMesLongo(mes): string`
  - `formatarDiaLista(data): string`

- [ ] **Step 1: Escrever os testes que falham**, com estes casos (entrada → saída esperada):

| Função | Casos |
|---|---|
| `hojeLocal(new Date(2026, 11, 2, 23, 59))` | `'2026-12-02'` |
| `mesDe` | `'2026-12-02'` → `'2026-12'` |
| `somarMeses` | `('2026-12', 1)` → `'2027-01'`; `('2026-01', -1)` → `'2025-12'`; `('2026-03', 13)` → `'2027-04'`; `('2026-05', 0)` → `'2026-05'` |
| `ultimoDia` | `'2026-02'` → 28; `'2028-02'` → 29; `'2026-04'` → 30; `'2026-12'` → 31 |
| `dataNoMes` | `('2026-02', 31)` → `'2026-02-28'`; `('2026-04', 31)` → `'2026-04-30'`; `('2026-12', 5)` → `'2026-12-05'` |
| `inicioDoMes` / `fimDoMes` | `'2026-12'` → `'2026-12-01'`; `'2026-02'` → `'2026-02-28'` |
| `dataValida` | `'2028-02-29'` true; `'2026-02-29'` false; `'2026-13-01'` false; `'abc'` false; `null` false |
| `mesValido` | `'2026-12'` true; `'2026-00'` false; `'2026-1'` false |
| `lerValor` | `'1.234,56'` → 123456; `'12,5'` → 1250; `'12.5'` → 1250; `'0,99'` → 99; `'R$ 10'` → 1000; `'1.234'` → 123400; `'10,'` → 1000; `''`, `'0'`, `'-5'`, `'abc'`, `'12,345'` → null |
| `lerValor(…, {aceitarZeroENegativo:true})` | `'-150,00'` → -15000; `'0'` → 0 |
| `formatarMoeda` (espaços normalizados) | 123456 → `'R$ 1.234,56'`; -500 → `'-R$ 5,00'` |
| `valorParaCampo` | 123456 → `'1234,56'`; -500 → `'-5,00'`; 1000 → `'10,00'` |
| `formatarData` | `'2026-12-02'` → `'02/12/2026'` |
| `formatarMes` / `formatarMesLongo` | `'2026-12'` → `'dez/2026'` / `'dezembro de 2026'` |
| `formatarDiaLista` | `'2026-12-02'` → `'qua, 02/12'` |

- [ ] **Step 2:** Rodar `node --test` → FAIL (módulos inexistentes).
- [ ] **Step 3:** Implementar `datas.js` e `formato.js`. `lerValor`:
  - tira `R$` e espaços;
  - com vírgula: ponto é separador de milhar e vírgula é decimal (0 a 2 casas);
  - só com ponto: `\d+\.\d{1,2}` é decimal; `\d{1,3}(\.\d{3})+` é milhar;
  - converte para centavos sem usar ponto flutuante.
  Meses e dias da semana vêm de listas fixas em português.
- [ ] **Step 4:** `node --test` → PASS.
- [ ] **Step 5:** Commit `feat: datas e formato`.

### Task 2: Cálculos

**Files:** Create `js/calculos.js`; Test `tests/calculos.test.js`

**Interfaces:**
- Consumes: `datas.js`.
- Produces:
  - `movimentos(dados, de, ate): Movimento[]` (ordem crescente de data). `Movimento` =
    `{data, tipo, valor, categoriaId, descricao, origem:'lancamento'|'fixa'|'parcela', refId, parcela?, totalParcelas?}`.
  - `valorParcelas(total, n): number[]`
  - `saldoEm(dados, data): number`
  - `resumoMes(dados, mes): {entradas, saidas, movimentos}`. Não aplica o corte do saldo inicial.
  - `previsao(dados, mesInicial, qtd = 12): {mes, entradas, saidas, saldoFim, movimentos}[]`. Aplica o corte do saldo
    inicial.
  - `situacaoLimite(uso, limite): 'ok'|'alerta'|'estourado'`
  - `usoLimites(dados, mes): {categoriaId, nome, uso, limite, situacao}[]`

- [ ] **Step 1: Testes que falham.** Fixture `base(extra)` = dados com as categorias `mercado` (gasto), `moradia`
  (gasto), `compras` (gasto), `salario` (entrada), `cartao.diaVencimento: 10` e listas vazias.

  | # | Situação | Esperado |
  |---|---|---|
  | 1 | Lançamentos em `2026-11-30`, `2026-12-01` e `2027-01-01`; `movimentos(d,'2026-12-01','2026-12-31')` | só o de `2026-12-01`, com `origem 'lancamento'` |
  | 2 | Fixa dia 31, início `2026-01`, fim `2026-04`; `movimentos(d,'2026-01-01','2026-12-31')` | datas `2026-01-31`, `2026-02-28`, `2026-03-31`, `2026-04-30` |
  | 3 | Fixa dia 5, início `2026-11`, sem fim; `movimentos(d,'2026-12-01','2027-02-28')` | `2026-12-05`, `2027-01-05`, `2027-02-05` |
  | 4 | Fixa dia 5; `movimentos(d,'2026-12-10','2027-01-31')` | só `2027-01-05` |
  | 5 | Compra 10000 em 3x, 1ª `2027-01`, vencimento 10 | valores 3333, 3333, 3334; datas `2027-01-10`, `2027-02-10`, `2027-03-10`; `parcela` 1..3; `totalParcelas` 3 |
  | 6 | Vencimento 31, compra em 2x, 1ª `2027-02` | `2027-02-28`, `2027-03-31` |
  | 7 | `valorParcelas` | `(60000,3)` → `[20000,20000,20000]`; `(100,3)` → `[33,33,34]`; `(5,1)` → `[5]` |
  | 8 | Sem saldo inicial: entrada 100000 em `2026-11-01`, gasto 30000 em `2026-12-01`, gasto 5000 em `2026-12-20` | `saldoEm('2026-12-10')` = 70000 |
  | 9 | Saldo inicial `{50000, '2026-12-01'}`: gasto 1000 em `2026-11-30`, gasto 2000 em `2026-12-01`, entrada 3000 em `2026-12-05` | `saldoEm('2026-12-05')` = 51000; `saldoEm('2026-12-04')` = 48000 |
  | 10 | Saldo inicial `{100000, '2026-12-01'}`, fixa entrada 500000 dia 5 desde `2026-12`, fixa gasto 150000 dia 10 desde `2026-12`, compra 60000 em 3x a partir de `2027-01`; `previsao(d,'2026-12',3)` | `2026-12`: 500000 / 150000 / 450000; `2027-01`: 500000 / 170000 / 780000; `2027-02`: 500000 / 170000 / 1110000 |
  | 11 | `previsao(d,'2026-12')` | 12 itens, último `2027-11` |
  | 12 | Saldo inicial `{0, '2026-12-15'}`, gasto 1000 em `2026-12-10`, gasto 2000 em `2026-12-20`; previsão de dez/2026 | saídas 2000; saldoFim -2000 |
  | 13 | `situacaoLimite` | `(7900,10000)` ok; `(8000,10000)` alerta; `(10000,10000)` alerta; `(10100,10000)` estourado |
  | 14 | `mercado` com limite 10000; gasto 5000 em `2026-12-02`; parcela de mercado em dez; gasto em jan; saldo inicial em `2026-12-15` | `usoLimites(d,'2026-12')` tem só `mercado`, com uso = 5000 + parcela (o corte do saldo inicial não se aplica) |
  | 15 | `resumoMes(d,'2026-12')` com entrada e gasto no mês | entradas e saídas somadas; movimentos do mês |

- [ ] **Step 2:** `node --test` → FAIL.
- [ ] **Step 3:** Implementar `calculos.js`.
  - `de` padrão = `'0000-01-01'`.
  - As contas fixas percorrem os meses de `max(inicio, mesDe(de))` até `min(fim ?? mesDe(ate), mesDe(ate))`.
  - `saldoEm` usa `saldoInicial?.data ?? '0000-01-01'` como `de`.
  - `previsao` usa `de = max(inicioDoMes(m), saldoInicial?.data)` e `saldoFim = saldoEm(fimDoMes(m))`.
  - `situacaoLimite` usa só inteiros: `uso*100 < limite*80` → ok; `uso <= limite` → alerta; senão estourado.
- [ ] **Step 4:** `node --test` → PASS.
- [ ] **Step 5:** Commit `feat: cálculos de saldo, previsão e limites`.

### Task 3: Dados, validação e backup

**Files:** Create `js/dados.js`; Test `tests/dados.test.js`

**Interfaces:**
- Consumes: `datas.js`.
- Produces:
  - constantes `CHAVE = 'financas.v1'` e `VERSAO = 1`;
  - `dadosPadrao()`;
  - `validarDados(obj): {ok:true, dados} | {ok:false, erro}`;
  - `carregar(storage): {dados, aviso: null|'corrompido'|'indisponivel'}`;
  - `salvar(storage, dados): boolean`;
  - `gerarId(): string`;
  - `textoBackup(dados, agoraIso): string`;
  - `lerBackup(texto): {ok:true, dados, resumo:{lancamentos, comprasCartao, fixas, categorias}} | {ok:false, erro}`;
  - `nomeArquivoBackup(hoje): string`;
  - `categoriaEmUso(dados, id): number`;
  - `precisaBackup(dados, agora = new Date()): boolean`.
- Categorias padrão (id fixo):
  - gasto: `mercado`, `moradia`, `contas-casa`, `transporte`, `alimentacao-fora`, `saude`, `lazer`, `compras`,
    `outros-gasto`;
  - entrada: `salario`, `extra`, `outros-entrada`.

- [ ] **Step 1: Testes que falham** (`storage` falso com `Map`; outro que lança erro em tudo):

  | # | Caso | Esperado |
  |---|---|---|
  | 1 | `dadosPadrao()` | `versao` 1; 12 categorias (9 de gasto e 3 de entrada) com ids únicos; `diaVencimento` 10; listas vazias; `saldoInicial` e `ultimoBackup` null |
  | 2 | `validarDados(dadosPadrao())` | ok |
  | 3 | Não-objeto / `versao` 2 | erro contém `formato` / `versão` |
  | 4 | Lançamento com valor 0; valor 12.5; data `2026-02-30`; categoria inexistente; entrada com categoria de gasto | erro contém `Lançamento 1` |
  | 5 | Compra com 25 parcelas | erro contém `Compra no cartão 1` |
  | 6 | Fixa com fim antes do início | erro contém `Conta fixa 1` |
  | 7 | Categorias com id repetido | erro contém `Categoria` |
  | 8 | `diaVencimento` 0 | erro contém `cartão` |
  | 9 | `carregar` com storage vazio | padrão, `aviso` null |
  | 10 | `carregar` com `'{x'` | padrão, `aviso` `'corrompido'`, cópia `'{x'` numa chave que começa com `financas.v1.corrompido.` |
  | 11 | `carregar` com storage que lança erro | `aviso` `'indisponivel'` |
  | 12 | `salvar`: storage ok / storage que lança / `null` | true e JSON gravado / false / false |
  | 13 | `lerBackup(textoBackup(d, iso))` | ok; dados iguais a `d`; resumo com as contagens |
  | 14 | `lerBackup('não é json')` | ok false, erro contém `ilegível` |
  | 15 | `precisaBackup` | sem dados → false; com lançamento e sem backup → true; backup há 3 dias → false; há 8 dias → true |
  | 16 | `categoriaEmUso` | conta lançamentos, compras e fixas que usam a categoria |
  | 17 | `nomeArquivoBackup('2026-12-02')` | `'financas-backup-2026-12-02.json'` |

- [ ] **Step 2:** `node --test` → FAIL.
- [ ] **Step 3:** Implementar `dados.js`.
  - `validarDados` devolve uma cópia só com os campos conhecidos.
  - Mensagens de erro em português, com a posição (base 1) do item.
- [ ] **Step 4:** `node --test` → PASS.
- [ ] **Step 5:** Commit `feat: dados, validação e backup`.

### Task 4: Casca do app (HTML, CSS, UI, estado, abas)

**Files:** Create `index.html`, `css/style.css`, `js/ui.js`, `js/app.js`, as 4 telas com conteúdo mínimo e
`.claude/launch.json` (fora do git).

**Interfaces:**
- `ui.js`:
  - `h(tag, attrs, ...filhos)`: `attrs` aceita `class`, `on<evento>`, `dataset` e atributos comuns; filhos podem ser
    texto, nó, `null` ou array;
  - `abrirFolha(titulo, conteudo): {fechar()}`;
  - `confirmar(mensagem, textoBotao = 'Excluir'): Promise<boolean>`.
- `app.js` monta o contexto `ctx` e o passa para cada tela `tela*(ctx): Element`:
  - `ctx.dados` e `ctx.hoje`;
  - `ctx.alterar(fn)`: aplica `fn(dados)`, salva, redesenha e devolve `true`/`false` conforme salvou;
  - `ctx.redesenhar()` e `ctx.irPara(aba)`;
  - `ctx.ui` (estado da tela: `mesLancamentos`);
  - `ctx.instalado`.

- [ ] **Step 1:** Criar os arquivos.
  - Barra de abas inferior com ícones SVG inline e o botão **+** flutuante, que chama `abrirFormLancamento(ctx)`.
  - Faixas de aviso na área `#avisos`: erro ao salvar e dados corrompidos aparecem em todas as abas; instalação,
    saldo inicial e backup só no Início.
- [ ] **Step 2:** Abrir com `python -m http.server` pelo `preview_start`, no tamanho 375×812. Esperado: as 4 abas
  trocam de tela, sem erro no console.
- [ ] **Step 3:** Commit `feat: casca do app`.

### Task 5: Formulários

**Files:** Create `js/telas/formularios.js`

**Interfaces (Produces):**
- `abrirFormLancamento(ctx, item?)`: `item` = `{origem:'lancamento'|'parcela', refId}`, ou nada para um lançamento
  novo.
- `abrirFormFixa(ctx, id?)`
- `abrirFormCategoria(ctx, tipo, id?)`
- `abrirFormSaldoInicial(ctx)`
- `abrirFormCartao(ctx)`

- [ ] **Step 1:** Implementar seguindo as regras da especificação (4.5, 4.6 e 4.4).
  - **Lançamento/compra:**
    - Tipo Gasto|Entrada.
    - Valor com `inputmode="decimal"`.
    - Data com `type=date` (padrão hoje) e categoria filtrada pelo tipo.
    - Descrição.
    - Forma de pagamento, só para gasto.
    - No cartão: parcelas de 1 a 24 e 1ª parcela com `type=month`. O padrão é o mês seguinte à data, e ele acompanha
      a data enquanto o usuário não o alterar à mão. Mostra também a prévia "3x de R$ 200,00".
    - Ao salvar, o item é removido da lista antiga e gravado na nova com o mesmo id.
    - Botão Excluir quando estiver editando, sempre com confirmação.
  - **Conta fixa:** descrição, valor, categoria, dia, início e fim; excluir com confirmação.
  - **Categoria:**
    - nome; limite só para gasto (vazio = sem limite);
    - excluir só se `categoriaEmUso` = 0; senão mostra "Categoria em uso em N itens".
  - **Saldo inicial:** valor (aceita negativo) e data (`max` = hoje).
  - **Cartão:** dia de 1 a 31.
  - Erros aparecem embaixo de cada campo; nada é salvo enquanto houver erro.
- [ ] **Step 2:** No navegador: criar, editar e excluir um de cada; conferir o JSON no `localStorage`.
- [ ] **Step 3:** Commit `feat: formulários`.

### Task 6: Telas Início e Lançamentos

**Files:** Create `js/telas/inicio.js`, `js/telas/lancamentos.js`

- [ ] **Step 1:** Início (especificação 4.1).
  - Saldo de hoje com `saldoEm`.
  - Resumo do mês com `resumoMes`.
  - Barras de limite com `usoLimites`, usando as classes `ok`, `alerta` e `estourado`.
  - Avisos: instalação (`!ctx.instalado`), saldo inicial ausente e `precisaBackup`.
- [ ] **Step 2:** Lançamentos (especificação 4.2).
  - Navegação de mês por `ctx.ui.mesLancamentos`.
  - Totais com `resumoMes`; lista em ordem decrescente, agrupada por dia com `formatarDiaLista`.
  - Marcadores "fixa" e "parcela i/n".
  - Toque → `abrirFormLancamento` ou `abrirFormFixa`.
  - Mês sem itens → "Nenhum lançamento neste mês".
- [ ] **Step 3:** Conferir no navegador com dados de exemplo; console sem erros.
- [ ] **Step 4:** Commit `feat: telas início e lançamentos`.

### Task 7: Previsão

**Files:** Create `js/telas/previsao.js`

- [ ] **Step 1:** Montar a tela com `previsao(ctx.dados, mesDe(ctx.hoje))`.
  - Gráfico SVG de 12 barras (`viewBox` fixo) com a linha do zero, barras negativas em vermelho e rótulo do mês
    embaixo.
  - Tabela com mês, entradas, saídas e saldo no fim; saldo negativo em vermelho.
  - Tocar numa barra ou linha abre uma folha com os movimentos do mês, agrupados em Contas fixas, Parcelas do cartão
    e Lançamentos, com subtotais.
- [ ] **Step 2:** Conferir com os dados do caso 10 da Task 2 (os mesmos números aparecem na tela).
- [ ] **Step 3:** Commit `feat: previsão`.

### Task 8: Ajustes e backup

**Files:** Create `js/telas/ajustes.js`, `js/backup.js`

**Interfaces:**
- `backup.js` produz:
  - `exportarBackup(dados): Promise<boolean>`: `true` quando o backup foi concluído;
  - `escolherArquivoTexto(): Promise<string|null>`.

- [ ] **Step 1:** `backup.js`.
  - Exportar:
    1. Tenta `navigator.share({files})` com `application/json`; se `canShare` recusar, tenta `text/plain`.
    2. Se o usuário cancelar (`AbortError`), devolve `false`.
    3. Se não houver compartilhamento, baixa por `<a download>`.
  - Escolher arquivo: `<input type=file>` sem `accept`, porque o iOS deixa arquivos `.json` acinzentados.
- [ ] **Step 2:** Ajustes (especificação 4.4).
  - Seções Saldo inicial, Contas fixas e salário, Categorias (gasto/entrada), Cartão, Backup, Como instalar e Versão.
  - Exportar atualiza `ultimoBackup` quando concluído.
  - Importar segue a sequência:
    1. `lerBackup`;
    2. mostra o resumo e pede confirmação ("Substituir todos os dados atuais?");
    3. só então substitui tudo, em `ctx.alterar`.
  - Erro de importação aparece numa folha com o motivo, e nada muda.
- [ ] **Step 3:** No navegador:
  1. exportar;
  2. apagar um lançamento;
  3. importar o arquivo exportado;
  4. conferir que o lançamento voltou.
- [ ] **Step 4:** Commit `feat: ajustes e backup`.

### Task 9: Instalação e offline

**Files:** Create `manifest.webmanifest`, `sw.js`, `ferramentas/gerar_icones.py`, `icons/icon-180.png`,
`icons/icon-192.png`, `icons/icon-512.png`; Test `tests/sw.test.js`

- [ ] **Step 1: Teste que falha** (`tests/sw.test.js`).
  - Lê a lista `ARQUIVOS` do `sw.js`.
  - Cada caminho (exceto `./`) precisa existir.
  - Todo arquivo dentro de `js/`, `css/` e `icons/`, além de `index.html` e `manifest.webmanifest`, precisa estar na
    lista.
- [ ] **Step 2:** `node --test` → FAIL.
- [ ] **Step 3:** Escrever o `sw.js` e o manifesto e gerar os ícones.
  - `sw.js`: cache `financas-1.0.0`.
    - `install`: `addAll` + `skipWaiting`.
    - `activate`: apaga os outros caches + `clients.claim`.
    - `fetch` (só GET): cache primeiro, depois rede.
  - Manifesto: conforme a especificação, seção 9.
  - Ícones: rodar `python ferramentas/gerar_icones.py`.
- [ ] **Step 4:** `node --test` → PASS. No navegador: o service worker fica ativo e, sem rede, o app recarrega.
- [ ] **Step 5:** Commit `feat: instalação e offline`.

### Task 10: Verificação final em tamanho de iPhone

- [ ] **Step 1:** `node --test` → todos PASS.
- [ ] **Step 2:** Percorrer em 375×812, nos temas claro e escuro, todos os fluxos manuais da seção 12 da
  especificação, com o console sem erros.
- [ ] **Step 3:** Corrigir o que aparecer (com teste, se for regra de cálculo) e fazer commit.

### Task 11: Publicação (só com OK do usuário)

- [ ] **Step 1:** Pedir o OK para criar o repositório público `lukkinhaz/financas` e publicar.
- [ ] **Step 2:** Publicar:
  1. `gh repo create lukkinhaz/financas --public --source . --push`;
  2. ativar o Pages (branch `main`, raiz) com
     `gh api -X POST repos/lukkinhaz/financas/pages -f "source[branch]=main" -f "source[path]=/"`.
- [ ] **Step 3:** Esperar o build e abrir `https://lukkinhaz.github.io/financas/`; conferir que o app carrega e que o
  service worker registra.
