<p align="center">
  <img src="docs/logo.png" alt="DevStats" width="300">
</p>

<p align="center">
  <strong>Sua atividade no GitHub, ao vivo no seu perfil do Discord.</strong>
</p>

<p align="center">
  <a href="https://github.com/benogoulart/DevStats/stargazers"><img src="https://img.shields.io/github/stars/benogoulart/DevStats?style=flat&color=yellow" alt="Estrelas"></a>
  <a href="https://github.com/benogoulart/DevStats/blob/main/LICENSE"><img src="https://img.shields.io/github/license/benogoulart/DevStats?style=flat" alt="Licença"></a>
  <a href="https://github.com/benogoulart/DevStats/commits/main"><img src="https://img.shields.io/github/last-commit/benogoulart/DevStats?style=flat" alt="Último commit"></a>
  <img src="https://img.shields.io/badge/Cloudflare-Workers-F38020?style=flat&logo=cloudflare&logoColor=white" alt="Cloudflare Workers">
</p>

<p align="center">
  <a href="README.md">English</a> | <strong>Português (BR)</strong>
</p>

---

DevStats é um [Cloudflare Worker](worker/) serverless que exibe sua **atividade no GitHub** no seu perfil do Discord usando o Discord Social SDK (Widgets v2). Cada push atualiza o widget em segundos, e um cron a cada hora mantém os números atualizados mesmo sem commits. Sem servidor 24/7, sem banco de dados — o plano gratuito da Cloudflare dá conta tranquilamente.

> **Nota:** Os Widgets v2 do Discord são experimentais e atualmente restritos ao perfil do dono da aplicação. O DevStats foi feito para esse caso de uso pessoal: uma aplicação do Discord, uma conta do GitHub.

## Prévia

<p align="center">
  <img src="docs/widget-preview.gif" width="470" alt="Prévia do widget DevStats">
</p>

## O que o widget mostra

| Campo | Origem |
|---|---|
| Avatar e nome | Perfil do GitHub |
| Bio | Perfil do GitHub |
| Linguagem principal | Linguagem mais comum entre seus repositórios |
| Repositórios ativos | Repositórios que receberam push nos últimos 30 dias |
| Último repositório | Repositório com o push mais recente |
| Último commit | Mensagem do commit mais recente |
| Commits hoje | Busca de commits do GitHub, no seu fuso horário |

## Como funciona

```mermaid
graph LR
    Push["Push no GitHub<br/>(webhook de GitHub App)"] --> Worker
    Cron["Cron a cada hora"] --> Worker
    Worker["Cloudflare Worker"] -->|buscar estatísticas| API["API do GitHub"]
    Worker -->|"PATCH perfil de identidade"| Widget["Widget no perfil do Discord"]
    Worker <--> KV[("Workers KV<br/><i>tokens OAuth</i>")]
```

Diagramas completos (fluxo de push, configuração OAuth, gatilhos de sincronização) estão em
[`ARCHITECTURE.md`](ARCHITECTURE.md).

Para cobrir **todos os repositórios atuais e futuros** com um único webhook, instale um GitHub App privado na sua conta com acesso a todos os repositórios, inscrevendo-se apenas em eventos `push` e apontando para o endpoint `/webhook/github` do Worker. Um webhook por repositório também funciona.

## Início rápido

As instruções completas estão em [`worker/README.md`](worker/README.md) (em inglês). Em resumo:

```bash
cd worker
npx wrangler login
npx wrangler kv namespace create DEVSTATS_KV   # paste the id into wrangler.toml
# edit wrangler.toml: DISCORD_APPLICATION_ID, DISCORD_USER_ID, GITHUB_USERNAME, KV id
npx wrangler secret put DISCORD_BOT_TOKEN
npx wrangler secret put DISCORD_CLIENT_SECRET
npx wrangler secret put GITHUB_WEBHOOK_SECRET
npx wrangler secret put SYNC_KEY
npx wrangler secret put GITHUB_TOKEN           # optional, but recommended
npx wrangler deploy
```

Depois adicione `https://<your-worker>/callback` como URL de redirecionamento OAuth2 no Discord Developer Portal, abra `https://<your-worker>/setup` uma vez para autorizar e aponte seu webhook do GitHub (ou GitHub App) para `https://<your-worker>/webhook/github`.

## Estrutura do repositório

```
DevStats/
├── worker/                  # toda a aplicação: Cloudflare Worker
│   ├── src/
│   │   ├── index.js         # webhook, configuração OAuth, estatísticas, sync do widget
│   │   └── widget-config.json
│   ├── wrangler.toml
│   └── README.md            # guia de deploy e configuração (em inglês)
├── docs/                    # logo, prévia, política de privacidade, termos
├── ARCHITECTURE.md          # diagramas Mermaid do design do Worker (em inglês)
├── CONTRIBUTING.md          # como contribuir (em inglês; leia antes de abrir um PR)
├── LICENSE
├── README.md
└── README.pt-BR.md
```

## Contribuindo

Contribuições são bem-vindas! O DevStats roda como um Worker em produção,
então leia primeiro o [CONTRIBUTING.md](CONTRIBUTING.md) (em inglês) — ele explica
como desenvolver localmente com segredos fictícios, o que nunca commitar e como
os pull requests são revisados (o deploy é feito apenas pelo mantenedor).

Primeira vez por aqui? Comece com uma
[good first issue](https://github.com/benogoulart/DevStats/labels/good%20first%20issue):
adicionar os primeiros testes, melhorar a documentação de self-hosting ou traduzir
este README. Se o DevStats for útil para você, uma estrela ajuda outras pessoas a encontrá-lo.

## Links

- [Política de Privacidade](docs/privacy.html)
- [Termos de Serviço](docs/terms.html)

## Licença

[MIT](LICENSE)
