# Servidor do "Buscar do banco"

Um Cloudflare Worker pequeno que fica entre o app e a [Pluggy](https://pluggy.ai).
Ele guarda as chaves da Pluggy, pega as transações da sua conta e do seu cartão e
devolve para o app já no formato dele. O app nunca vê as chaves da Pluggy.

```
iPhone (app) ──código de acesso──▶ Worker (Cloudflare) ──chaves──▶ Pluggy ──▶ Meu Pluggy ──▶ seus bancos
```

## O que fica onde

| O quê | Onde fica | Quem vê |
|---|---|---|
| Client ID e Client Secret da Pluggy | segredo do Worker | só o Worker |
| Ids das conexões (itemId) | segredo do Worker | só o Worker |
| Código de acesso do app | segredo do Worker e no aparelho | você |
| Transações | só passam pelo Worker (não são gravadas nem registradas) | você |

## Instalar (uma vez)

1. **Meu Pluggy**: crie a conta em <https://meu.pluggy.ai> e conecte seus bancos (conta e cartão).
2. **Pluggy (desenvolvedor)**: crie a conta em <https://dashboard.pluggy.ai>, crie uma aplicação e
   anote o Client ID e o Client Secret. O secret vale 180 dias.
3. **Ligar o Meu Pluggy na aplicação**: no painel, em Aplicações → sua aplicação → Demo →
   Connect Account → escolha **MeuPluggy**. Cada banco vira uma conexão; copie o id de cada uma
   (aparece em "Connected Items").
4. **Publicar o Worker** (nesta pasta):

   ```sh
   npx wrangler login
   npx wrangler deploy
   npx wrangler secret put PLUGGY_CLIENT_ID
   npx wrangler secret put PLUGGY_CLIENT_SECRET
   npx wrangler secret put PLUGGY_ITEM_IDS     # ids separados por vírgula
   npx wrangler secret put CODIGO_APP          # mínimo 16 caracteres; você vai digitar no app
   ```

5. **No app**: Ajustes → Banco → Conectar. Informe o endereço do Worker
   (`https://financas-banco.<sua-conta>.workers.dev`) e o código de acesso.

## Manutenção

- **A cada 180 dias**: gere um novo Client Secret na Pluggy e rode de novo
  `npx wrangler secret put PLUGGY_CLIENT_SECRET`.
- **A cada 1 ano**: a autorização de cada banco no Meu Pluggy vence. O app avisa 30 dias antes.
  Renove no Meu Pluggy e refaça o passo 3; **o id da conexão pode mudar**, então atualize
  `PLUGGY_ITEM_IDS`.
- **Trocar o código de acesso**: `npx wrangler secret put CODIGO_APP` e digite o novo no app.

## Limites conhecidos

- O Meu Pluggy atualiza os bancos uma vez por dia; compras de hoje podem só aparecer amanhã.
- Busca no máximo os últimos 90 dias.
- Categorias da Pluggy podem vir vazias no plano gratuito; o app sugere pela descrição.
