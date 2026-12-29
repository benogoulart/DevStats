# DevStats Worker (Cloudflare)

Versão serverless do DevStats para uso pessoal: recebe o webhook do GitHub,
busca as stats e atualiza o widget do Discord. Sem servidor 24/7, sem Fly,
sem PC ligado. Plano gratuito da Cloudflare cobre com folga.

## Como funciona

```
push no GitHub -> webhook -> Worker -> API do GitHub (stats)
                                  -> PATCH no widget do Discord
cron de hora em hora -> mesma sincronização (mantém os números frescos)
```

## Deploy (uma vez)

Pré-requisitos: Node.js instalado e conta gratuita na Cloudflare.

```bash
cd worker
npx wrangler login
npx wrangler kv namespace create DEVSTATS_KV   # cole o id no wrangler.toml
# edite o wrangler.toml: DISCORD_USER_ID e o id do KV
npx wrangler secret put DISCORD_BOT_TOKEN
npx wrangler secret put DISCORD_CLIENT_SECRET
npx wrangler secret put GITHUB_WEBHOOK_SECRET  # invente uma senha longa
npx wrangler secret put SYNC_KEY               # invente outra, p/ /refresh manual
npx wrangler secret put GITHUB_TOKEN           # opcional, mas recomendado
npx wrangler deploy
```

O deploy imprime a URL, algo como `https://devstats.<seu-subdominio>.workers.dev`.

## Conectar (uma vez)

1. No [Discord Developer Portal](https://discord.com/developers/applications),
   no app do DevStats → OAuth2 → Redirects, adicione
   `https://devstats.<seu-subdominio>.workers.dev/callback`.
2. Abra `https://devstats.<seu-subdominio>.workers.dev/setup` no navegador e
   autorize. Os tokens ficam no KV e o Worker renova sozinho.
3. Para sincronizar em todos os repos (atuais e futuros) de uma vez, crie um
   GitHub App privado (Settings → Developer settings → GitHub Apps):
   - Webhook URL: `https://devstats.<seu-subdominio>.workers.dev/webhook/github`
   - Webhook secret: o mesmo valor de `GITHUB_WEBHOOK_SECRET`
   - Permissões: Contents e Metadata, somente leitura
   - Evento: apenas `push`
   - Instalação: somente na sua conta, em **All repositories**

   Alternativa: cadastrar o webhook repo por repo em Settings → Webhooks,
   com a mesma URL, content type `application/json`, o mesmo secret e
   apenas o evento `push`.

Pronto: cada push atualiza o perfil em segundos. Para forçar uma
sincronização: `GET /refresh?key=<SYNC_KEY>`.

## Limites e diferenças para o bot Java

- Comandos slash (`/widget setup` etc.) não existem aqui — o setup é a
  página `/setup`. Para uso pessoal não fazem falta.
- Linguagem principal é calculada pela linguagem de cada repo, não por
  bytes (o Java fazia uma chamada por repo; o plano free permite 50
  subrequests por invocação).
- Um usuário só (o dono). Multiusuário continua sendo o bot Java.
