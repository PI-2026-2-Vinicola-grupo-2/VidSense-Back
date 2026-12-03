# VidSense · Back-end

API REST do Projeto Integrador **VidSense**, um sistema de monitoramento climático e logístico para o vinhedo, no Vale do São Francisco.

O back-end cuida da autenticação, do controle de acesso por perfil, da leitura e validação dos dados climáticos do ThingSpeak, da emissão de alertas, da estimativa da janela de colheita, dos dados de mercado e da gestão de usuários.

## Visão geral

O back-end foi desenvolvido com **Python e FastAPI** e está hospedado em produção no **Render**. O banco de dados em produção é o **PostgreSQL do Supabase**.

```text
ESP32 + DHT
      │
      │ publica no canal
      ▼
ThingSpeak (canal 3500405)
      │
      │ API REST (sincronização)
      ▼
FastAPI — Render
      │
      ├── JWT (autenticação)
      ├── RBAC (perfis)
      ├── Rate limiting
      ├── Validação dos dados (RF05)
      ├── Alertas (RF09)
      └── SQLAlchemy
      │
      ▼
Supabase PostgreSQL
      │
      ▼
Frontend (HTML/CSS/JS)
```

## Produção

### API

```text
https://vidsense-back.onrender.com
```

### Documentação interativa

```text
https://vidsense-back.onrender.com/docs
```

### Banco de dados

O banco de produção é fornecido pelo **Supabase**, com PostgreSQL. As credenciais não ficam no código-fonte: no ambiente de produção, elas são configuradas no painel do Render.

> Não publique no GitHub a senha do banco, a chave JWT, as chaves de API ou qualquer outro secret.

## Stack

- **Python 3.11+**
- **FastAPI**: criação da API REST
- **Uvicorn**: servidor ASGI
- **SQLAlchemy**: acesso ao banco
- **PostgreSQL** (Supabase): banco em produção
- **python-jose**: JWT
- **bcrypt**: hash de senhas
- **SlowAPI**: limite de requisições
- **Pydantic / Pydantic Settings**: validação e configuração
- **Requests**: integração com o ThingSpeak
- **cryptography (Fernet)**: criptografia de dados sensíveis
- **Pytest**: testes automatizados
- **GitHub Actions**: integração contínua

## Funcionalidades

### Autenticação

Login com e-mail e senha. Em caso de sucesso, a API devolve um token JWT com o perfil e a organização do usuário. Em caso de falha, a resposta é sempre a mesma ("E-mail ou senha inválidos"), para não revelar quais contas existem.

### Controle de acesso (RBAC)

Três perfis:

- `produtor_exportador`
- `analista_dados`
- `administrador`

A permissão é verificada no back-end, pela dependência `require_role(...)`, em cada rota restrita. O front só esconde links; quem bloqueia de fato é a API.

**Matriz de permissões** (✅ 200 permitido · ⛔ 403 negado · 🔒 401 sem login):

| Rota | produtor_exportador | analista_dados | administrador | sem token |
|---|:-:|:-:|:-:|:-:|
| `GET /clima/atual` | ✅ | ✅ | ✅ | ✅ |
| `GET /clima/historico` | ⛔ | ✅ | ✅ | 🔒 |
| `POST /clima/sincronizar` | ⛔ | ⛔ | ✅ | 🔒 |
| `GET /alertas` | ✅ | ✅ | ✅ | 🔒 |
| `GET /alertas/historico` | ✅ | ✅ | ✅ | 🔒 |
| `GET /previsao/janela-colheita` | ✅ | ✅ | ✅ | 🔒 |
| `GET /mercado/resumo` | ✅ | ✅ | ✅ | 🔒 |
| `GET /admin/usuarios` | ⛔ | ⛔ | ✅ | 🔒 |
| `POST /admin/usuarios` | ⛔ | ⛔ | ✅ | 🔒 |
| `PATCH /admin/usuarios/{id}/perfil` | ⛔ | ⛔ | ✅ | 🔒 |
| `POST /clientes` | ⛔ | ⛔ | ✅ | 🔒 |
| `GET /clientes` | ⛔ | ✅ | ✅ | 🔒 |
| `GET /clientes/{id}` | ⛔ | ⛔ | ✅ | 🔒 |

**Como funciona:** o login coloca o `role` dentro do JWT assinado. A dependência `require_role(...)` lê o token em cada requisição e responde `401` se não houver login válido, ou `403` se o perfil não estiver na lista da rota.

**Demonstração do 403 (sem o front-end):**

```bash
# 1) login como produtor e guarda o token
TOKEN=$(curl -s -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"produtor@exemplo.com","senha":"********"}' | python -c 'import sys,json;print(json.load(sys.stdin)["access_token"])')

# 2) acesso negado -> HTTP 403
curl -i "$API/clima/historico?horas=24" -H "Authorization: Bearer $TOKEN"

# 3) mesma rota com token de analista ou administrador -> HTTP 200
```

Os testes da matriz estão em `app/tests/test_rbac.py`.

### Isolamento entre organizações

Cada usuário e cada cliente pertence a uma **organização** (coluna `organizacao`). No login, a organização é gravada no token JWT (claim `org`), e as rotas leem a organização **do token assinado**, nunca do corpo da requisição.

- `GET /clientes` e `GET /clientes/{id}` só retornam clientes da organização do usuário. Cliente de outra organização responde `404`, sem revelar que existe.
- `POST /clientes` grava o cliente na organização do administrador que o cadastra.
- As rotas de `/admin/usuarios` só enxergam e alteram usuários da própria organização.
- Dados climáticos, previsão, alertas e mercado são compartilhados entre organizações, pois não pertencem a um cliente.
- Tokens emitidos antes dessa mudança não têm a organização e recebem `401` nas rotas acima. Basta fazer login de novo.

**Migração do banco existente.** Execute no SQL Editor do Supabase **antes** do deploy. É compatível com a versão anterior do código:

```sql
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS organizacao VARCHAR NOT NULL DEFAULT 'org-a';
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS organizacao VARCHAR NOT NULL DEFAULT 'org-a';
CREATE INDEX IF NOT EXISTS ix_usuarios_organizacao ON usuarios (organizacao);
CREATE INDEX IF NOT EXISTS ix_clientes_organizacao ON clientes (organizacao);
```

Limitação: o cadastro público aceita o campo `organizacao`. Em produção, o vínculo deveria ser feito por convite ou pelo administrador.

### Criptografia de dados sensíveis

O documento do cliente (`POST /clientes`) é cifrado com **Fernet** (AES-128-CBC + HMAC-SHA256) antes de ser gravado em `clientes.documento_cifrado`. A chave fica na variável `ENCRYPTION_KEY` (painel do Render ou `.env` local), nunca no código.

Para gerar uma chave:

```bash
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

Guarde a chave com cuidado: sem ela, os dados cifrados não podem ser recuperados, e trocá-la impede a leitura dos registros antigos. Sem `ENCRYPTION_KEY` configurada, as rotas de clientes respondem `503`.

A listagem (`GET /clientes`) mostra o documento **mascarado**. O detalhe (`GET /clientes/{id}`) decifra o documento apenas para exibição, e só para o administrador.

### Rate limiting

Algumas rotas têm limite de requisições para reduzir abuso e tentativas excessivas de acesso. O login é limitado a 10 por minuto e o cadastro a 5 por minuto, por origem.

### CORS

As origens permitidas são definidas na variável `CORS_ORIGINS`. Ela precisa incluir a origem local do front (`http://127.0.0.1:5500`) e a URL pública do front em produção.

### HTTPS

Em produção, o back-end redireciona requisições HTTP para HTTPS, quando a variável `ENVIRONMENT` está como `production`.

### Tratamento dos dados (RF05)

Antes de gravar uma leitura do ThingSpeak, o sistema valida:

- **Identificador, data, temperatura e umidade** precisam estar presentes. Leituras sem algum desses campos são descartadas.
- **Faixas aceitas:** temperatura entre -10 e 60 °C, umidade entre 0 e 100%.
- **Duplicatas:** a mesma leitura repetida no lote é descartada, e leituras já gravadas não são inseridas de novo.
- **Umidade do solo** fora da faixa é tratada como ausente, sem descartar a leitura inteira.

O total de leituras descartadas é registrado no log.

### Alertas (RF09)

Os alertas são calculados sobre a leitura mais recente:

- **Risco:** umidade alta ou baixa, temperatura alta ou baixa, solo seco (quando `ALERTA_SOLO_SECO` está configurado).
- **Condição ideal de colheita (janela ideal):** temperatura e umidade dentro da faixa favorável. Aparece como alerta informativo.
- **Sem leitura recente:** quando a última leitura passa de `STALE_MINUTES`, o sistema informa a falta de dados em vez de alertar.

Os alertas de risco e de janela ideal são gravados na tabela `alertas_emitidos`, uma única vez cada, usando uma chave estável. Isso acontece na sincronização das leituras, mesmo que ninguém consulte a tela. A rota `GET /alertas/historico` devolve esse histórico.

### Mercado (RF03)

`GET /mercado/resumo` devolve preço por kg, variação do dia, demanda por destino e uma série de 90 dias. Os dados são **simulados** e gerados uma única vez no banco (tabela `dados_mercado`). A resposta traz `"origem": "simulado"`, e o front identifica isso na tela.

### Previsão da janela de colheita

`GET /previsao/janela-colheita` devolve uma estimativa de 7 dias, com temperatura, umidade e pontuação para colheita. A rota é **provisória**: usa médias do histórico e regras de pontuação, não um modelo preditivo. Com menos de sete dias de histórico, a confiança fica nula e os valores são ilustrativos.

## Endpoints

| Endpoint | Método | Acesso | Descrição |
|---|---|---|---|
| `/health` | GET | Público | Verifica se a API está disponível |
| `/auth/register` | POST | Público (somente produtor) | Cria conta de produtor |
| `/auth/login` | POST | Público (10 por minuto) | Autentica e devolve o JWT |
| `/clima/atual` | GET | Público | Última leitura, com indicação de defasagem |
| `/clima/historico` | GET | `analista_dados`, `administrador` | Histórico; aceita `horas` de 1 a 720 |
| `/clima/sincronizar` | POST | `administrador` | Sincroniza leituras do ThingSpeak sem duplicar `entry_id` |
| `/alertas` | GET | Autenticado | Alertas calculados sobre a última leitura |
| `/alertas/historico` | GET | Autenticado | Alertas emitidos e gravados |
| `/previsao/janela-colheita` | GET | Autenticado | Estimativa da janela de colheita |
| `/mercado/resumo` | GET | Autenticado | Preço, demanda e série de 90 dias (simulados) |
| `/admin/usuarios` | GET | `administrador` | Lista usuários da organização, sem expor o hash da senha |
| `/admin/usuarios` | POST | `administrador` | Cadastra usuário de qualquer perfil |
| `/admin/usuarios/{id}/perfil` | PATCH | `administrador` | Altera o perfil; o administrador não altera a própria conta |
| `/clientes` | POST | `administrador` | Cadastra cliente; o documento é cifrado |
| `/clientes` | GET | `analista_dados`, `administrador` | Lista clientes, com documento mascarado |
| `/clientes/{id}` | GET | `administrador` | Detalhe do cliente, com documento decifrado para exibição |

A documentação interativa fica em `/docs`.

## Integração com o ThingSpeak

O back-end lê o canal climático do ThingSpeak para obter as leituras enviadas pelo dispositivo IoT.

Canal utilizado: **3500405**

| Campo | Informação |
|---|---|
| `field1` | Temperatura |
| `field2` | Umidade do ar |
| `field3` | Umidade do solo (opcional; ainda sem sensor instalado) |

A integração fica em `app/services/thingspeak_client.py`. A sincronização das leituras fica em `app/services/ingestion_service.py`.

## Banco de dados: Supabase

O back-end usa SQLAlchemy para se comunicar com o PostgreSQL. As tabelas são criadas na inicialização da API.

| Tabela | Conteúdo |
|---|---|
| `usuarios` | Contas, com senha em hash (bcrypt) e organização |
| `clientes` | Clientes, com documento cifrado e organização |
| `leituras_climaticas` | Leituras sincronizadas do ThingSpeak |
| `alertas_emitidos` | Alertas de risco e de janela ideal, gravados uma vez cada |
| `dados_mercado` | Série de preços e demanda simulada |

Variáveis de conexão:

| Variável | Finalidade |
|---|---|
| `DB_HOST` | Host do PostgreSQL |
| `DB_PORT` | Porta do PostgreSQL |
| `DB_NAME` | Nome do banco |
| `DB_USER` | Usuário do banco |
| `DB_PASSWORD` | Senha do banco |

> Os valores reais dessas variáveis não devem ser publicados no repositório.

## Variáveis de ambiente

Exemplo de configuração:

```env
JWT_SECRET_KEY=chave-secreta-forte
JWT_ALGORITHM=HS256
JWT_EXPIRE_MINUTES=60
THINGSPEAK_CHANNEL_ID=3500405
THINGSPEAK_READ_API_KEY=
CORS_ORIGINS=http://localhost:5500,http://127.0.0.1:5500
DB_HOST=
DB_PORT=5432
DB_NAME=
DB_USER=
DB_PASSWORD=
ENCRYPTION_KEY=
ENVIRONMENT=development
ALERTA_UMIDADE_ALTA=80
ALERTA_UMIDADE_BAIXA=40
ALERTA_TEMP_ALTA=32
ALERTA_TEMP_BAIXA=18
STALE_MINUTES=60
ALERTA_SOLO_SECO=
```

Em produção, os valores devem ser configurados no próprio Render. Não deixe variáveis numéricas cadastradas sem valor: uma variável vazia faz o serviço falhar ao iniciar.

Os limiares de alerta e a faixa da janela ideal são **provisórios** e devem ser validados com um técnico de campo.

## Estrutura do projeto

```text
VidSense-Back/
├── main.py
├── requirements.txt
├── .env.example
├── .gitignore
├── .github/
│   └── workflows/
│       └── ci.yml
├── app/
│   ├── core/            # configuração, banco, rate limit, segurança e criptografia
│   ├── models/          # modelos do banco e schemas Pydantic
│   ├── routers/
│   │   ├── admin.py     # gestão de usuários (RF12)
│   │   ├── alertas.py   # alertas e histórico de alertas (RF09)
│   │   ├── auth.py      # login e cadastro
│   │   ├── clientes.py  # clientes, com documento cifrado
│   │   ├── clima.py     # leitura atual, histórico e sincronização
│   │   ├── mercado.py   # mercado simulado (RF03)
│   │   └── previsao.py  # janela de colheita (estimativa)
│   ├── services/
│   │   ├── alertas_service.py    # regras de alerta e registro no histórico
│   │   ├── ingestion_service.py  # sincronização e tratamento dos dados (RF05)
│   │   ├── mercado_service.py    # série simulada de mercado
│   │   └── thingspeak_client.py  # leitura do canal
│   └── tests/           # testes automatizados
└── scripts/
    └── benchmark_rbac.py
```

## Como executar localmente

### 1. Clonar o repositório

```bash
git clone <URL_DO_REPOSITORIO>
cd VidSense-Back
```

### 2. Criar o ambiente virtual

Windows:

```powershell
python -m venv .venv
.venv\Scripts\activate
```

Linux/macOS:

```bash
python3 -m venv .venv
source .venv/bin/activate
```

### 3. Instalar as dependências

```bash
pip install -r requirements.txt
```

### 4. Configurar o `.env`

Crie o arquivo `.env` a partir do `.env.example` e preencha as variáveis. Não coloque o `.env` no Git.

### 5. Iniciar a API

```bash
uvicorn main:app --reload
```

A API fica em `http://localhost:8000`, e a documentação em `http://localhost:8000/docs`.

## Testes

Execute, com o ambiente virtual ativo:

```bash
python -m pytest app/tests -q
```

Os testes usam SQLite em memória, desativam o rate limit e substituem o cliente do ThingSpeak, então não dependem de internet. Eles também rodam no GitHub Actions a cada alteração.

Os testes cobrem: autenticação, controle de acesso por perfil, senhas em hash, secrets, isolamento entre organizações, criptografia, clima, alertas, sincronização de alertas, tratamento dos dados, previsão, mercado, administração de usuários, integração com o ThingSpeak e a rota de saúde.

## Deploy no Render

O back-end é hospedado no Render. A configuração do serviço é:

```text
Build: pip install -r requirements.txt
Start: uvicorn main:app --host 0.0.0.0 --port $PORT
```

As variáveis de ambiente de produção devem ser cadastradas no próprio Render, e o banco é o PostgreSQL do Supabase.

## Segurança

Controles presentes no projeto:

- autenticação JWT, com expiração de 60 minutos;
- hash de senhas com bcrypt;
- RBAC aplicado no back-end, com 401 e 403;
- isolamento de dados por organização, com a organização lida do token;
- criptografia de documentos de clientes com Fernet;
- limite de requisições em login e cadastro;
- CORS configurável;
- secrets por variáveis de ambiente;
- redirecionamento para HTTPS em produção;
- validação de entrada com Pydantic.

Nunca devem ser versionados:

- `.env`;
- senhas, inclusive as de teste;
- chave JWT;
- chave de criptografia (`ENCRYPTION_KEY`);
- credenciais do Supabase/PostgreSQL;
- chaves do ThingSpeak.

## Status atual

- [x] API FastAPI
- [x] Autenticação JWT
- [x] RBAC (perfis e 401/403)
- [x] Isolamento entre organizações
- [x] Criptografia de documentos de clientes
- [x] Rate limiting
- [x] CORS
- [x] Integração com o ThingSpeak
- [x] Tratamento e validação dos dados (RF05)
- [x] Alertas de risco e de janela ideal, com histórico (RF09)
- [x] Mercado com dados simulados (RF03)
- [x] Gestão de usuários: listar, cadastrar e alterar perfil (RF12)
- [x] PostgreSQL em produção via Supabase
- [x] API hospedada no Render
- [x] Testes automatizados
- [x] CI com GitHub Actions
- [ ] Ingestão automática contínua das leituras (hoje a sincronização ocorre sob demanda e nas consultas ao histórico)
- [ ] Modelo preditivo de janela de colheita
- [ ] API de logística (embarques, fretes e prazos)
- [ ] Registro de eventos de segurança (logins, falhas e acessos negados) para o relatório

## Repositórios relacionados

- **Front-end:** `VidSense-Front`, dashboard web que consome esta API.
- **IoT:** ESP32 com sensor DHT e sensor de umidade do solo, publicando no canal ThingSpeak 3500405.
- **Banco:** Supabase PostgreSQL, usado pelo back-end em produção.

## Equipe

Grupo 02 · Projeto Integrador, 4º módulo ADS.

## Computação em nuvem · entrega do Grupo 02

**Sistema:** https://vidsense-iot.vercel.app/ · **Saúde:** https://vidsense-back.onrender.com/health · **[Execuções no GitHub Actions](../../actions)** · **[Relatório técnico](docs/nuvem/relatorio-nuvem-vidsense.pdf)**

A API está na raiz, o site em `frontend/` e o firmware em `firmware/`. A importação dos repositórios originais mantém os commits dos autores. As alterações integradas passam por pull request e a produção acompanha a main.

![Comunicação entre navegador, Vercel, Render, ThingSpeak e Supabase](docs/nuvem/arquitetura.png)

| Componente | Serviço | Modelo |
|---|---|---|
| Interface | Vercel | PaaS para build e distribuição estática |
| API | Render | PaaS para execução do FastAPI |
| Persistência | Supabase PostgreSQL | DBaaS, modalidade de PaaS |
| Canal dos sensores | ThingSpeak | SaaS de telemetria |

A nuvem pública multicloud permite usar uma plataforma própria para cada função. Os arquivos do site vão com o build; os dados do usuário e as medições são estruturados e ficam no PostgreSQL.

### Reprodução da publicação

1. No Supabase, crie o banco ou use o projeto de produção existente. Obtenha host, porta, banco e credenciais da conexão compatível com a rede do Render (session pooler quando necessário). Antes de alterar uma base existente, faça cópia e confira as migrações documentadas acima. A aplicação cria as tabelas em uma base vazia na inicialização.
2. Para um serviço novo, conecte o repositório ao Render por Blueprint usando `render.yaml`. Para o serviço existente, confira branch, comandos, variáveis e saúde no painel, mantendo a URL atual. Defina o deploy automático nativo como Off para que apenas o Actions dispare a publicação. Configure as chaves reais no painel. Preserve as chaves existentes ao atualizar. Em um canal público do ThingSpeak, a chave de leitura é opcional.
3. Copie o Deploy Hook desse serviço para o segredo `RENDER_DEPLOY_HOOK_URL` do ambiente GitHub **production**, em Settings → Environments. Se a URL pública da API mudar, configure também a variável `PUBLIC_API_URL` nesse ambiente. Mantenha o acesso restrito à main. O segredo nunca vai no README, nos prints ou no frontend.
4. Na Vercel, conecte o projeto ao repositório integrado, defina a raiz como `frontend`, a produção como `main` e o preset como Other. Preserve o domínio do projeto existente. Configure a variável pública `PUBLIC_API_URL` com a URL HTTPS do Render. Em desenvolvimento use localhost; em preview prefira uma API de teste. A origem da Vercel deve estar em `CORS_ORIGINS` no Render. O arquivo `frontend/vercel.json` define instalação, build, testes e diretório de saída.
5. Abra um PR. Os workflows CI e Site instalam dependências, fazem build e executam testes em push e PR. Ao integrar na main, o job deploy solicita o SHA testado, aguarda /version e /health. A Vercel repete o build e os testes antes de publicar. Confira o SHA no Render e no Deployment da Vercel. Para exigir os dois checks antes do merge, habilite-os na proteção da main.

| Configuração | Desenvolvimento | Produção |
|---|---|---|
| ENVIRONMENT e CORS_ORIGINS | development e origem local | production e origem HTTPS da Vercel |
| DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD | SQLite se o host for omitido | Conexão do projeto Supabase; PGSSLMODE=require |
| JWT_SECRET_KEY, ENCRYPTION_KEY | Chaves locais exclusivas | Segredos persistentes no Render |
| THINGSPEAK_CHANNEL_ID, THINGSPEAK_READ_API_KEY | Canal de teste; chave apenas se privado | Canal de produção e chave de leitura se privado |
| PUBLIC_API_URL | Endereço da API local no ambiente do build | URL pública HTTPS no projeto Vercel |
| RENDER_DEPLOY_HOOK_URL | Dispensável | Segredo no GitHub para um único serviço |

Em desenvolvimento consulte `.env.example` da API e `frontend/.env.example`. Para executar o build do frontend com a API local no Git Bash, rode `PUBLIC_API_URL=http://localhost:8000 npm run build` em frontend e sirva o diretório dist. Na API, omita variáveis numéricas opcionais em branco. Em produção defina DB_HOST para evitar o fallback para SQLite.

### Operação, recuperação e custos

Abra Render → serviço → Logs e consulte /health. Relacione o horário e o código de resposta ao registro do Uvicorn. /version identifica a revisão após o primeiro deploy desta alteração. O relatório inclui captura da resposta de saúde. Para o banco Free, exporte com pg_dump em formato customizado, conserve a cópia cifrada fora do projeto e ensaie pg_restore num banco de teste. Preserve também a chave Fernet. O Pro oferece backups diários com retenção de sete dias.

Estimativa acadêmica em US$/mês: para 10 usuários e um sensor, Vercel Hobby + Render Free + Supabase Free + ThingSpeak gratuito = **0**. Para 100 usuários e um sensor, Vercel Hobby (0) + Render Starter (7) + Supabase Pro com um Micro (25) + ThingSpeak gratuito (0) = **32**. A ampliação inclui disponibilidade contínua da API e backups diários, assumindo uso dentro das franquias. Premissas e capturas oficiais estão no [relatório](docs/nuvem/relatorio-nuvem-vidsense.pdf).
