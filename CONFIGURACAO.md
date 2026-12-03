# Como rodar o Frotix

## 1. Depois de puxar a `main`

Sempre que alguém adicionar uma biblioteca, rode:

```bash
npm install
npx expo run:android
```

- `npm install` baixa o que falta em `node_modules`.
- `npx expo run:android` recompila o app. Isso é necessário quando a biblioteca nova tem parte nativa (como `expo-print`). Sem isso, o app abre com tela vermelha "Unable to resolve module".

## 2. Arquivo `.env` (na raiz do projeto)

Copie o `.env.example` para `.env` e preencha. O `.env` nunca vai para o GitHub.

| Variável | Para quê |
| --- | --- |
| `SUPABASE_URL` | Obrigatória no backend local e no Render. URL do projeto Supabase. |
| `SUPABASE_SERVICE_ROLE_KEY` | Obrigatória no backend local e no Render. Chave administrativa; somente no servidor, nunca no app. O backend recusa chaves públicas. |
| `SUPABASE_ANON_KEY` | Obrigatória no backend local e no Render. Usada somente no cliente de autenticação. |
| `JWT_SECRET` | Obrigatória no backend local e no Render; assina sessões Frotix e deve ter no mínimo 32 caracteres. |
| `SUPABASE_KEY` | Alias legado temporário, opcional. Só é aceito quando o papel da chave é `service_role`; prefira migrar para `SUPABASE_SERVICE_ROLE_KEY`. |
| `GOOGLE_WEB_CLIENT_ID` | Opcional no backend, mas deve corresponder a `src/config/google.js` para o login Google. |
| `EXPO_PUBLIC_API_URL` | Obrigatória no app em desenvolvimento e exclusiva desse modo. Builds de produção usam `https://frotix.onrender.com`; não configure chave de serviço nesta variável. |
| `EMAIL_CONFIRM_REDIRECT_URL` | Opcional; destino da confirmação de cadastro no Supabase. |
| `PASSWORD_RECOVERY_REDIRECT_URL` | Opcional; deep link padrão `frotix://auth/recovery`. |
| `PORT` | Opcional localmente (padrão `3000`); no Render, use a porta fornecida pela plataforma. |

Para subir o backend, configure no `.env` local e no Render as quatro variáveis obrigatórias: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY` e `JWT_SECRET`. O alias legado `SUPABASE_KEY` só substitui a chave de serviço enquanto a migração de configuração estiver pendente e nunca aceita chave `anon`/`publishable`.

Para gerar um `JWT_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

No Render, defina as quatro variáveis obrigatórias em **Environment**. Não altere a configuração do serviço pelo código nem coloque chaves Supabase no app.

## 3. Banco de dados

As mudanças no banco ficam em `backend/database/migrations/`. Cada arquivo roda **uma vez** no SQL Editor do Supabase, antes de publicar o backend que depende dele.

- `2026-11-19_correcoes_testes.sql`: tabelas `veiculos` e `manutencoes`, colunas novas em `viagens` e `formas_pagamento`, e remoção da coluna `password` de `usuarios`.

Para recuperação de senha, autorize `frotix://auth/recovery` em **Supabase Auth > URL Configuration > Redirect URLs** e mantenha o template de recuperação usando o link oficial `{{ .ConfirmationURL }}`. A confirmação de cadastro continua usando `EMAIL_CONFIRM_REDIRECT_URL` e seu fluxo existente. Não foi configurada nem presumida uma URL de produção.

## 4. Rodar

```bash
npm run backend:dev      # Express local, sem retenção GPS automática
npx expo start --dev-client
npm run test:backend     # testes do backend (sem tocar no banco de verdade)
```

`npm run backend:dev` inicia o mesmo servidor Express e as mesmas rotas/middlewares de `backend/server.js`, mas define `NODE_ENV=development` e desativa a retenção GPS automática. Para habilitá-la explicitamente nesse modo, configure `FROTIX_ENABLE_GPS_RETENTION=true`; isso pode apagar posições antigas do projeto Supabase configurado no `.env`. O backend Express local continua usando esse projeto remoto, não um banco local.

Para usar o backend local durante o desenvolvimento, configure `EXPO_PUBLIC_API_URL` em `.env.development.local`:

```
EXPO_PUBLIC_API_URL=http://10.0.2.2:3000
```

O valor acima é para o emulador Android. Em um aparelho conectado por USB, encaminhe a porta com `adb reverse tcp:3000 tcp:3000` e use `http://localhost:3000`; em dispositivo físico na mesma rede, use o IP local do computador. Reinicie o Metro após alterar o arquivo. Se a variável estiver ausente no desenvolvimento, o app informa o erro em vez de chamar o Render. Builds de produção usam o backend do Render.

## 5. Login e permissões

Todas as rotas, menos `/auth/*`, exigem o token devolvido no login (`Authorization: Bearer <token>`). O token vale 12 horas.

| Perfil | Pode |
| --- | --- |
| Admin (1) | Tudo, incluindo gerenciamento de usuários |
| Gestor de Frota (2) | Veículos, rotas, viagens, manutenções, relatórios |
| Financeiro (3) | Números financeiros, categorias, formas de pagamento, relatórios |
| Motorista (4) | As próprias viagens e lançamentos, enviar comprovantes |

O cadastro, consulta, edição e desativação de usuários são exclusivos do Admin.
