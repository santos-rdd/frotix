# Guia de deploy e instalação do Frotix

## Visão geral

- Aplicativo: Expo SDK 57 / React Native.
- API: Node.js e Express, iniciada em produção com `node backend/server.js`.
- API de produção: `https://frotix.onrender.com`.
- Identificador Android: `com.frotix.android`.
- O aplicativo não contém credenciais administrativas do Supabase. A chave `SUPABASE_SERVICE_ROLE_KEY` pertence somente ao ambiente do backend.
- A configuração local do backend ainda usa o projeto Supabase apontado pelas variáveis do `.env`; backend local não significa banco local. Para testes com escrita, prefira um projeto Supabase de desenvolvimento.

## Desenvolvimento local

### Backend

1. Copie `.env.example` para `.env` e preencha as variáveis no computador, sem compartilhar ou versionar o arquivo.
2. O backend precisa de `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` e `JWT_SECRET`. O segredo JWT deve ter pelo menos 32 caracteres.
3. Inicie o serviço:

   ```powershell
   npm run backend:dev
   ```

4. Verifique a resposta local em `http://localhost:3000/`. A rota de saúde retorna o nome do serviço; não executa uma validação de leitura/escrita no Supabase.

`npm run backend:dev` executa o mesmo `backend/server.js`, com todas as rotas e middlewares, mas define `NODE_ENV=development`; nesse modo, a retenção GPS fica desabilitada por padrão. Para habilitá-la explicitamente, defina `FROTIX_ENABLE_GPS_RETENTION=true`.

**Atenção:** a inicialização normal (`npm run backend` ou `node backend/server.js`) mantém a retenção GPS ativa e remove imediatamente posições com mais de 90 dias que não pertencem a viagens ativas. O servidor usa o Supabase remoto apontado pelo `.env`; confirme o projeto e autorize a limpeza antes de iniciar nesse modo.

### Aplicativo Android

Configure `EXPO_PUBLIC_API_URL` em `.env.development.local` (arquivo ignorado pelo Git):

- Emulador Android: `http://10.0.2.2:3000`
- Dispositivo Android por USB, com `adb reverse tcp:3000 tcp:3000`: `http://localhost:3000`
- Dispositivo físico na mesma rede Wi-Fi: `http://<IP-LAN-do-computador>:3000`; permita a porta 3000 no firewall somente na rede privada.

Em modo de desenvolvimento, a variável é obrigatória: se estiver ausente, o aplicativo informa a configuração faltante em vez de enviar chamadas ao Render.

Reinicie o Metro depois de alterar variáveis:

```powershell
npx expo start
```

Para executar em Android com ambiente nativo local:

```powershell
npx expo run:android
```

`EXPO_PUBLIC_API_URL` é embutida no JavaScript do aplicativo e nunca deve conter senhas, tokens ou chaves. Não inclua arquivos `.env` no Git.

## Backend de produção no Render

No serviço Web Service do Render, use a raiz do repositório, Node.js, comando de build `npm ci` e comando de início:

```text
node backend/server.js
```

Configure no painel **Environment** do Render:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `JWT_SECRET`
- `GOOGLE_WEB_CLIENT_ID` se o login Google for usado
- `EMAIL_CONFIRM_REDIRECT_URL` e `PASSWORD_RECOVERY_REDIRECT_URL` quando os respectivos fluxos estiverem configurados

Não defina `EXPO_PUBLIC_API_URL` com segredos no Render nem coloque variáveis administrativas no aplicativo. O Render fornece `PORT`; o backend usa essa variável automaticamente. Após uma publicação autorizada, confira `https://frotix.onrender.com/` e os logs do serviço.

O código não configura o painel do Render nem confirma os valores atualmente cadastrados. Essas verificações continuam sendo uma etapa manual.

## Supabase e autenticação

- O backend local e o serviço Render usam as credenciais Supabase configuradas em seus próprios ambientes.
- Configure os URLs de redirecionamento de confirmação/recuperação em **Authentication > URL Configuration** antes de testar esses fluxos.
- Para recuperação de senha, o deep link padrão do aplicativo é `frotix://auth/recovery`. Confira também o template de recuperação de senha e a entrega SMTP no painel do Supabase.
- Configure SMTP próprio para envio confiável de e-mails; a disponibilidade do provedor padrão não foi validada nesta tarefa.
- Não execute migrations automaticamente pelo backend. Confirme o estado remoto antes de aplicar qualquer SQL. As migrations `2026-11-20_distancia_prevista.sql` e `2026-11-20_idempotencia_transacoes.sql` foram reportadas como já aplicadas manualmente; não as reaplique.
- Alertas do Supabase relacionados a `view_projecao_caixa` e `handle_new_user` dependem das definições e políticas existentes no projeto remoto. Nenhuma consulta, migration ou alteração remota foi realizada nesta tarefa.

## Roboto

As fontes Roboto e a licença OFL estão em `assets/fonts/`. O aplicativo carrega os pesos locais antes de exibir a navegação; a fonte não depende de conexão com a internet. Após atualizar o bundle, valide a tipografia em Android e iOS, pois esta tarefa não incluiu teste visual em dispositivos.

## APK Android de distribuição interna

O projeto nativo Android está versionado. A variante `release` usa uma chave própria configurada fora do repositório pelas variáveis de ambiente `FROTIX_RELEASE_STORE_FILE`, `FROTIX_RELEASE_STORE_PASSWORD`, `FROTIX_RELEASE_KEY_ALIAS` e `FROTIX_RELEASE_KEY_PASSWORD`. A variante `release` nunca usa a chave debug; sem essas quatro variáveis, o build release não terá uma assinatura válida.

Fluxo local, depois de configurar a assinatura release com credenciais guardadas fora do repositório:

```powershell
npx expo prebuild --platform android
Set-Location android
.\gradlew.bat assembleRelease
```

O arquivo esperado é `android/app/build/outputs/apk/release/app-release.apk`. Não distribua APK `debug` como versão de produção. Antes de compartilhar, confirme que a chave de assinatura release, os certificados Google Sign-In e as permissões foram configurados para o identificador `com.frotix.android`.

Para instalar um APK release assinado em um dispositivo autorizado:

```powershell
adb install -r .\app\build\outputs\apk\release\app-release.apk
```

O usuário pode precisar autorizar a instalação de aplicativos da origem usada para receber o APK. Distribua o arquivo por um canal privado e mantenha a chave de assinatura fora do APK e do Git.

O build de produção usa `https://frotix.onrender.com`: o código só permite `EXPO_PUBLIC_API_URL` quando `__DEV__` é verdadeiro. Essa separação tem teste automatizado, mas nenhum APK foi gerado nesta tarefa.

## Validações e tarefas ainda manuais

- Executar testes automatizados locais com `npm test`, `npm run test:backend` e `npm run test:offline`.
- Validar login Google, e-mail de recuperação, permissões e sincronização em dispositivo físico com contas de teste.
- Configurar e validar variáveis, SMTP, redirects e políticas no Render/Supabase com autorização do responsável.
- Confirmar as migrations no banco remoto antes de qualquer atualização; nenhuma migration remota foi executada durante esta tarefa.
- Revisar alertas remotos do Supabase com acesso às definições atuais de views, funções, grants e RLS.
- Validar geração e instalação do APK release assinado; não foram feitos deploy, commit, push ou build de APK nesta tarefa.
