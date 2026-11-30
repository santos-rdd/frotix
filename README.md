Frotix — Gestão Financeira e Logística de Frotas
Aplicativo móvel para apoiar a gestão financeira e operacional de pequenas frotas. O Frotix reúne informações de veículos, viagens, motoristas e movimentações financeiras em uma única aplicação Android, com controle de acesso por perfil e suporte a operações offline em fluxos compatíveis.

Repositório: github.com/santos-rdd/frotix
Plataforma documentada: Android
Licença: MIT
Este repositório contém o aplicativo mobile, a API backend e os testes automatizados. As instruções abaixo descrevem o ambiente de desenvolvimento e a geração de um APK para testes. Um APK de teste não deve ser tratado como versão pronta para publicação na Google Play.

Validação registrada em 30/11/2026: a última execução reportada pelo agente apresentou 154 testes aprovados, exportação dos bundles Android e iOS concluída, dependências Expo alinhadas e nenhuma vulnerabilidade nas dependências de produção verificadas por npm audit --omit=dev. Esses resultados não substituem testes manuais em aparelhos físicos.

Sumário
- Objetivo do projeto
- Funcionalidades
- Perfis e controle de acesso
- Arquitetura
- Tecnologias
- Tipografia
- Pré-requisitos
- Configuração do ambiente
- Executar o backend
- Executar o aplicativo
- Gerar e instalar o APK em um Android físico
- Guia complementar de Deploy e Instalação
- Configuração do login Google
- Banco de dados e migrações
- Testes e validação
- Segurança
- Estrutura do repositório
- Limitações e observações
- Licença
Objetivo do projeto
O Frotix foi desenvolvido como uma solução integrada de gestão financeira e logística. A proposta é centralizar rotinas que normalmente ficam distribuídas entre planilhas, registros manuais e ferramentas diferentes, oferecendo aos responsáveis pela frota e aos motoristas uma visão compartilhada das operações autorizadas para cada perfil.

O sistema conecta o aplicativo Android a uma API própria. A API aplica regras de negócio e controle de acesso e integra os dados ao Supabase. No dispositivo, o SQLite oferece persistência local para os fluxos preparados para operação offline e posterior sincronização.
Funcionalidades
Os módulos do projeto incluem:
Autenticação e acesso
- Autenticação com conta Google.
- Autenticação por e-mail e senha, conforme cadastro e configuração do ambiente.
- Sessões gerenciadas pela API.
- Controle de acesso conforme o perfil do usuário.
Gestão financeira
- Registro de entradas e saídas.
- Organização por categorias e formas de pagamento.
- Consulta de informações e resumos financeiros.
- Recursos relacionados a dívidas e seus lançamentos.
- Anexação de comprovantes nos fluxos compatíveis.
Gestão de frota
- Cadastro e consulta de veículos.
- Informações relacionadas à manutenção da frota.
- Associação de veículos, motoristas e viagens conforme as permissões do usuário.
Viagens e hodômetro
- Consulta e acompanhamento de viagens.
- Registro de início e conclusão de viagem.
- Registro de hodômetro e validações relacionadas à quilometragem.
- Solicitação de confirmação explícita ao concluir uma viagem quando a quilometragem excede o limite de referência de 3.000 km; o backend também valida essa condição.
- Acompanhamento de posições de GPS durante viagens ativas, mediante permissão do dispositivo.
Indicadores e relatórios
- Resumos e indicadores financeiros e operacionais.
- Informações de viagens e quilometragem.
- Exportação de relatórios em PDF e CSV nos fluxos disponíveis.
Operação offline
- Persistência local com SQLite.
- Fila local para operações preparadas para sincronização.
- Tentativa de sincronização com a API quando a conectividade retorna.
- Monitoramento da conectividade do dispositivo.
A disponibilidade offline não significa que todas as telas e operações funcionem sem internet. Login, consultas remotas, sincronização, mapas e recursos que dependem de serviços externos podem exigir conexão. O comportamento deve ser validado por funcionalidade.

Perfis e controle de acesso
O aplicativo utiliza perfis com permissões distintas. A autorização é verificada na navegação e nas operações protegidas do backend.
Perfil	Responsabilidade geral
Administrador	Administração do sistema e acesso às funcionalidades administrativas autorizadas.
Gestor de Frota	Rotinas de frota, veículos, viagens e acompanhamento operacional.
Financeiro	Rotinas e informações financeiras autorizadas.
Motorista	Consulta e execução das próprias viagens e operações atribuídas ao motorista.


As permissões efetivas devem ser conferidas nas regras de autorização do projeto. A existência de uma tela no aplicativo não substitui a validação de autorização no backend.
Arquitetura
O Frotix utiliza uma arquitetura cliente-servidor, organizada em módulos:
1. Aplicativo mobile: interface desenvolvida em React Native com Expo. A navegação é organizada com React Navigation, e as telas utilizam componentes e serviços do próprio projeto.
2. Persistência local: SQLite, por meio do expo-sqlite, armazena dados locais necessários aos fluxos offline. A fila de sincronização mantém operações pendentes até que possam ser enviadas.
3. Conectividade: NetInfo auxilia na identificação do estado da conexão e nos momentos em que a sincronização pode ser tentada.
4. API: backend Node.js/Express centraliza endpoints, validações, autenticação e regras de acesso.
5. Serviços gerenciados: Supabase fornece PostgreSQL e serviços de autenticação/armazenamento utilizados pela aplicação. A API utiliza credenciais de servidor que não devem ser distribuídas no aplicativo.
O projeto não deve ser descrito como Clean Architecture ou MVVM sem uma decisão arquitetural formal que comprove a adoção integral desses padrões. A descrição acima representa a organização observável do sistema.
Tecnologias
Camada	Tecnologias principais
Aplicativo	React Native 0.86, React 19, Expo SDK 57
Tipografia	Roboto, com arquivos locais em assets/fonts/ e carregamento antes da navegação
Navegação	React Navigation 7
Autenticação Google	@react-native-google-signin/google-signin e Google Play Services
Persistência offline	expo-sqlite
Conectividade	@react-native-community/netinfo
Mapas e localização	react-native-maps, expo-location
API	Node.js (ES Modules), Express 5
Dados e serviços	Supabase, PostgreSQL, Supabase Auth e Storage
Testes	Node.js Test Runner (node:test)
Build Android	Gradle, Android SDK e Expo CLI


As versões exatas das dependências estão registradas em package.json e package-lock.json. A validação mais recente reportada confirmou o alinhamento das dependências Expo com o SDK 57.
Tipografia
O aplicativo utiliza a família Roboto. Os arquivos de fonte ficam em assets/fonts/, com pesos disponibilizados de 300 a 900. O carregamento das fontes ocorre antes da navegação principal para evitar a exibição inicial com uma família tipográfica diferente. Componentes de texto utilizam o wrapper compartilhado robotoText.js quando aplicável.

A família tipográfica pode mudar a forma das letras, mas a configuração foi feita para preservar os tamanhos, cores, dimensões e demais propriedades visuais existentes.
Pré-requisitos
Para preparar o ambiente de desenvolvimento, instale:
- Git.
- Node.js 20 ou versão compatível com a configuração atual do Expo SDK do projeto, com npm.
- Java JDK 17 e JAVA_HOME configurado.
- Android Studio e Android SDK compatíveis com o projeto.
- Android SDK Platform-Tools (adb) disponível no PATH.
- Um dispositivo Android com Depuração USB habilitada ou um emulador Android.
- Acesso ao projeto Supabase e às credenciais de desenvolvimento necessárias.
- Credenciais OAuth do Google configuradas para o aplicativo, caso vá testar login Google.
Confirme as versões instaladas:
node --version
npm --version
java -version
adb version
Configuração do ambiente
1. Clonar o repositório
git clone https://github.com/santos-rdd/frotix.git
cd frotix
2. Instalar dependências
Na primeira instalação, utilize o lockfile:
npm ci
Se estiver trabalhando em uma branch que alterou dependências, execute novamente npm ci depois de atualizar o repositório.
3. Criar o arquivo de ambiente
Na raiz do projeto, copie o arquivo de exemplo:

Windows PowerShell:
Copy-Item .env.example .env
macOS/Linux:
cp .env.example .env
Preencha o .env com os valores do ambiente de desenvolvimento. As variáveis principais são:
Variável	Finalidade
SUPABASE_URL	URL do projeto Supabase.
SUPABASE_SERVICE_ROLE_KEY	Chave administrativa usada exclusivamente pelo backend. Nunca deve ser incluída no aplicativo.
SUPABASE_ANON_KEY	Chave pública utilizada pelo cliente de autenticação conforme a configuração do projeto.
JWT_SECRET	Segredo usado pelo backend para assinar sessões; utilize um valor aleatório forte com pelo menos 32 caracteres.
GOOGLE_WEB_CLIENT_ID	Client ID Web utilizado na validação do login Google no backend.
EMAIL_CONFIRM_REDIRECT_URL	URL de retorno para confirmação de cadastro, quando configurada.
PASSWORD_RECOVERY_REDIRECT_URL	Deep link de retorno da recuperação de senha. O esquema do aplicativo é frotix://auth/recovery.
PORT	Porta do backend; localmente, o padrão é 3000.
EXPO_PUBLIC_API_URL	Endereço da API usado pelo aplicativo em desenvolvimento. Deve ser definido no arquivo local de ambiente do Expo, como .env.development.local; não coloque um endereço local em builds de produção.


O .env da raiz é destinado às variáveis usadas pelo backend. A URL pública consumida pelo aplicativo deve ser configurada separadamente no ambiente de desenvolvimento, conforme a seção Executar o aplicativo. Não versione arquivos locais de ambiente.

Gere um segredo aleatório para JWT_SECRET com:
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
Não reutilize o exemplo acima como segredo fixo. Gere um valor próprio e mantenha-o fora do Git.
Importante: o backend utiliza o Supabase. Não é necessário criar manualmente um PostgreSQL local nem uma tabela users como descrito em versões antigas deste README. As tabelas e funções do projeto são mantidas no Supabase e suas migrações estão versionadas no repositório.

Executar o backend
Com o .env preenchido, inicie o servidor em um terminal na raiz do projeto:
npm run backend
O script executa node --watch ./backend/server.js. Por padrão, o servidor local utiliza a porta 3000, salvo configuração diferente em PORT.

A rota raiz pode ser utilizada para conferir se o processo está respondendo:
http://localhost:3000/
A resposta esperada é um JSON indicando que o serviço frotix-backend está ativo.

Mantenha esse terminal aberto durante os testes que dependem da API.
Executar o aplicativo
Backend local com emulador Android
Crie ou edite o arquivo .env.development.local na raiz do projeto e configure o endereço especial que permite ao emulador Android acessar o computador host:
EXPO_PUBLIC_API_URL=http://10.0.2.2:3000
Backend local com celular Android físico
Para um aparelho conectado por USB, configure em .env.development.local:
EXPO_PUBLIC_API_URL=http://localhost:3000
No terminal, confirme que o dispositivo aparece:
adb devices
Encaminhe a porta do computador para o aparelho:
adb reverse tcp:3000 tcp:3000
Se o encaminhamento for removido ao desconectar o cabo, execute o comando novamente.
Iniciar o aplicativo em desenvolvimento
Com o backend ativo e a URL correspondente ao dispositivo configurada, execute:
npx expo run:android
Para iniciar somente o servidor Metro de um development build já instalado:
npx expo start --dev-client
A configuração atual separa desenvolvimento e produção: em desenvolvimento, o aplicativo exige EXPO_PUBLIC_API_URL; em produção, utiliza https://frotix.onrender.com. A leitura da URL local é condicionada ao modo de desenvolvimento. Não copie .env.development.local para o ambiente de produção nem gere um bundle de produção com endereço local.

Depois de alterar variáveis EXPO_PUBLIC_*, reinicie o Metro para que os valores sejam incorporados ao bundle:
npx expo start --dev-client --clear
A URL da API é incorporada ao bundle no momento do build. Alterar o .env sem reconstruir ou reiniciar o processo de desenvolvimento pode deixar o aplicativo utilizando o endereço anterior. A configuração de produção deve continuar utilizando https://frotix.onrender.com; nunca publique um build de produção apontando para localhost ou 10.0.2.2.

Gerar e instalar o APK em um Android físico
Esta seção descreve a geração de um APK para teste interno. O projeto possui a variante Android standaloneDebug, além das variantes padrão do Gradle.
1. Preparar o Android
- Ative as Opções do desenvolvedor no aparelho.
- Habilite Depuração USB.
- Conecte o aparelho ao computador por cabo.
- Autorize a depuração no aviso exibido pelo Android.
- Confirme a conexão:
adb devices
2. Gerar o APK de teste
Na raiz do repositório, execute no Windows PowerShell:
cd android
.\gradlew.bat :app:assembleStandaloneDebug
cd ..
Em macOS/Linux:
cd android
./gradlew :app:assembleStandaloneDebug
cd ..
O APK da variante standaloneDebug deve ser gerado em:
android/app/build/outputs/apk/standaloneDebug/app-standaloneDebug.apk
Se o nome ou o caminho mudar em uma atualização do Gradle, confira a saída da tarefa de build e a pasta android/app/build/outputs/apk/.
3. Instalar diretamente por USB
Com o dispositivo conectado:
adb install -r android/app/build/outputs/apk/standaloneDebug/app-standaloneDebug.apk
A opção -r solicita a reinstalação preservando os dados compatíveis do aplicativo. Para uma instalação limpa, desinstalar o aplicativo pode remover dados locais; faça isso somente quando tiver certeza de que não há informações offline pendentes.
4. Instalar transferindo o arquivo
Também é possível:
1. Copiar app-standaloneDebug.apk para o celular por USB, armazenamento em nuvem ou outro meio confiável.
2. Abrir o arquivo no gerenciador de arquivos do Android.
3. Autorizar temporariamente a instalação pelo aplicativo utilizado para abrir o APK, caso o Android solicite essa permissão.
4. Confirmar a instalação e abrir o Frotix.
5. Validar a instalação
Depois de abrir o aplicativo:
- Confirme que a tela de login é exibida.
- Realize a autenticação com uma conta de teste autorizada.
- Verifique se o aplicativo alcança o backend configurado.
- Teste as funcionalidades correspondentes ao perfil utilizado.
- Teste operações offline somente nos fluxos que oferecem esse suporte e confirme a sincronização quando a conexão retornar.
- Verifique as permissões de localização ao testar o acompanhamento de viagens.
Atenção à assinatura: standaloneDebug é uma variante de teste e utiliza assinatura de debug. O trabalho reportado em 30/11/2026 não confirmou a configuração de uma chave própria para release. Portanto, não trate o APK de teste como versão pronta para a Google Play. Antes da publicação, configure uma chave de assinatura própria, guarde-a fora do repositório e valide o processo de release. APK assinado com chave de debug não é adequado para publicação na Google Play.
Guia complementar de Deploy e Instalação
O passo a passo essencial de geração e instalação do APK está descrito neste README. A equipe também preparou um guia complementar de Deploy e Instalação como artefato separado. Antes de publicar esse material junto ao repositório, salve o arquivo final na pasta de documentação (por exemplo, docs/) e adicione aqui o link relativo para o caminho efetivamente utilizado. Não foi incluído um link fictício porque o relatório de execução não confirmou que o artefato separado já esteja versionado neste repositório.
Configuração do login Google
O login Google depende de credenciais OAuth configuradas no Google Cloud Console e compatíveis com a identidade Android do aplicativo.
- Nome do pacote Android: com.frotix.android.
- O projeto utiliza um Client ID Web para a validação do token no backend.
- A configuração do cliente Google no aplicativo está em src/config/google.js.
- O backend recebe a configuração correspondente por GOOGLE_WEB_CLIENT_ID, conforme o .env.example.
- A credencial Android deve utilizar o SHA-1 correspondente ao certificado com que o aplicativo de teste foi assinado.
- Se a tela de consentimento OAuth estiver em modo de teste, as contas utilizadas precisam estar autorizadas como usuários de teste no Google Cloud Console.
Não copie chaves privadas ou segredos OAuth para o repositório. O Client ID é um identificador público, mas credenciais privadas e tokens devem permanecer protegidos.
Banco de dados e migrações
O projeto utiliza o Supabase como serviço de dados. As migrações do backend ficam em:
backend/database/migrations/
As migrações SQL devem ser revisadas e aplicadas no projeto Supabase correspondente ao ambiente antes de disponibilizar uma versão do backend que dependa delas. Execute-as na ordem definida pelos nomes/versões dos arquivos e mantenha o histórico de migrações.

O SQLite do aplicativo é utilizado para persistência local. Suas migrações ficam em:
src/database/migrations/
As migrações locais são aplicadas pelo próprio aplicativo e não substituem as migrações SQL do Supabase. A migração 006_reparar_tabela_posicoes_gps.js foi adicionada para reparar bancos SQLite legados nos quais a tabela posicoes_gps_pendentes não tenha sido criada devido ao conflito histórico de numeração da migração 005. A correção preserva os dados locais existentes; não é necessário limpar o banco apenas para aplicar essa migração.

Não compartilhe a SUPABASE_SERVICE_ROLE_KEY com o aplicativo mobile. Ela deve permanecer exclusivamente no ambiente seguro do backend.
Testes e validação
Os scripts disponíveis em package.json incluem:
# Suíte completa
npm test

# Testes específicos do backend
npm run test:backend

# Testes dos fluxos offline e rastreamento
npm run test:offline
Para validar a exportação do aplicativo Android:
npx expo export --platform android
Para verificar a compatibilidade de dependências e configurações Expo:
npx expo-doctor
Para verificar vulnerabilidades conhecidas das dependências:
npm audit
Na validação reportada em 30/11/2026, os resultados foram: npm test com 154 testes aprovados; npm run test:backend com 64 aprovados; npm run test:offline com 28 aprovados; npx expo install --check sem incompatibilidades Expo reportadas; npm audit --omit=dev sem vulnerabilidades nas dependências de produção; e exportações Android e iOS concluídas. Esses números representam aquela execução e podem mudar conforme novas alterações forem integradas.

A execução dos testes automatizados não substitui testes em aparelho físico. Antes de uma entrega, valide login, permissões por perfil, fluxos financeiros, viagens, GPS, operação offline e sincronização em dispositivos reais. A validação reportada ainda não incluiu testes visuais completos em dispositivos Android e iOS.
Segurança
- Nunca versione .env, keystores, senhas, tokens ou credenciais privadas.
- Use .env.example apenas como modelo, sem valores secretos.
- Mantenha SUPABASE_SERVICE_ROLE_KEY exclusivamente no backend.
- Utilize contas de teste e dados não sensíveis durante demonstrações.
- Não execute scripts de limpeza ou correção de dados de produção sem revisar os registros afetados e manter um backup.
- A autorização do aplicativo deve ser garantida também pelo backend, não apenas por ocultação de telas.
Estrutura do repositório
frotix/
├── android/                       # Projeto nativo Android e configuração Gradle
├── assets/                        # Imagens, ícones, recursos visuais e fontes Roboto
├── backend/                       # API Node.js/Express
│   ├── database/migrations/       # Migrações SQL do Supabase
│   ├── routes/                    # Rotas HTTP
│   ├── services/                  # Serviços e regras de backend
│   └── server.js                  # Inicialização do servidor
├── src/                           # Aplicativo React Native
│   ├── database/migrations/       # Migrações SQLite locais
│   ├── config/                    # Configurações do aplicativo
│   ├── ...                         # Componentes e serviços; inclui o wrapper de texto Roboto
│   └── ...                        # Telas, componentes e serviços
├── tests/                         # Testes do aplicativo
├── App.js                         # Entrada e navegação principal
├── app.json                       # Configuração Expo
├── package.json                   # Dependências e scripts
├── package-lock.json              # Lockfile npm
├── .env.example                   # Modelo de variáveis de ambiente
└── README.md                      # Esta documentação
Limitações e observações
- A disponibilidade de recursos depende do perfil, das permissões concedidas e da conexão com os serviços necessários.
- Operações offline são limitadas aos fluxos implementados com persistência local e sincronização; recursos dependentes de API, autenticação, mapas ou provedores externos podem exigir internet.
- O acompanhamento de localização depende da permissão do usuário, do GPS do aparelho e de uma viagem em andamento.
- Serviços públicos de roteamento e geocodificação podem ter limites de uso e disponibilidade. Não devem ser considerados infraestrutura com SLA para operação comercial.
- A publicação na loja exige assinatura de release com chave própria, configuração de produção e validação completa dos requisitos da Google Play.
Licença
Este projeto está disponibilizado sob a licença MIT. Consulte o arquivo LICENSE para os termos completos.
