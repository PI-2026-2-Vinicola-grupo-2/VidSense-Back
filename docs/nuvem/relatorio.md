---
lang: pt-BR
documentclass: article
fontsize: 12pt
papersize: a4
geometry: [left=3cm, top=3cm, right=2cm, bottom=2cm]
mainfont: Liberation Serif
linestretch: 1.4
colorlinks: true
urlcolor: teal
header-includes:
  - \usepackage{float}
---

\thispagestyle{empty}
\begin{center}
\textbf{ANÁLISE E DESENVOLVIMENTO DE SISTEMAS}\\
Projeto Integrador · Computação em Nuvem\\
Turma 45 · Grupo 02
\vspace{2cm}

Mateus Henrique\\
Bernado dos Santos\\
Gustavo Bezerra\\
Rafael Henrique\\
Bruno Augusto\\
André Luis
\vfill

{\LARGE\textbf{VidSense}}\\[0.3cm]
{\large Arquitetura e publicação de um sistema de monitoramento de vinhedos}

\vspace{1.3cm}
Relatório técnico da segunda unidade\\
Professor Ronierison Maciel
\vfill
3 de dezembro de 2026
\end{center}
\newpage

# 1 Arquitetura

O VidSense permite ao produtor do Vale do São Francisco consultar a temperatura, a umidade e a idade da última medição antes de decidir se precisa ir ao vinhedo. O navegador baixa a interface na Vercel e consulta a API no Render. A API busca as medições no ThingSpeak, valida os valores e grava o histórico no PostgreSQL do Supabase.

**Figura 1 – Comunicação entre os componentes do VidSense**

![](arquitetura.png){width=94%}

Fonte: elaboração a partir dos repositórios da equipe (2026). As setas indicam quem inicia cada comunicação. O firmware descreve a coleta prevista; a disponibilidade atual do sensor depende do equipamento em campo.

| Componente | Modelo e motivo da escolha |
|---|---|
| Vercel | PaaS. A plataforma publica as páginas e distribui os arquivos estáticos sem exigir que a equipe mantenha um servidor web. |
| Render | PaaS. A equipe fornece o código Python e o comando de inicialização. O provedor executa a API e termina a conexão HTTPS pública. |
| Supabase | Banco como serviço (DBaaS), modalidade de PaaS. O PostgreSQL relaciona contas, clientes, medições e alertas. |
| ThingSpeak | SaaS. O dispositivo publica no canal de telemetria pronto e a API consulta suas leituras. |

A implantação é em **nuvem pública com múltiplos provedores**. O ESP32 é um dispositivo de campo. Os fluxos documentados recebem medições estruturadas; imagens e estilos fazem parte da publicação do site. Não foi identificado envio de arquivos pelo usuário que exigisse armazenamento de objetos.

\newpage

# 2 Deploy e integração contínua

Na versão pública consultada, o backend já instalava as dependências e executava testes pelo GitHub Actions. A execução [46720070866](https://github.com/PI-2026-2-Vinicola-grupo-2/VidSense-Back/actions/runs/46720070866) terminou com sucesso para o commit 9696f8c. O frontend já tinha configuração de URLs limpas na Vercel. A tela de login e a rota de saúde responderam durante a verificação de 3 de dezembro.

**Alterações preparadas para integração.** A proposta reúne a API, o frontend e o firmware no VidSense-Back, preservando o histórico dos três repositórios. A Vercel passa a ler a pasta frontend desse repositório. O fluxo da API instala os pacotes de requirements.txt, compila os módulos Python e roda a suíte de testes em cada push e pull request. Os testes usam banco local e independem das credenciais de produção. Somente um push aprovado pelos testes na main aciona o deploy hook do Render para o SHA exato. O fluxo espera a rota /version identificar esse commit e a rota /health responder com sucesso.

O arquivo render.yaml descreve a instância, o runtime Python, o comando de build, o processo Uvicorn, o ambiente e a rota de saúde. O frontend tem um build estático que reúne os arquivos em dist. O Actions testa a tela de login e o cliente da API. Na publicação, a integração Git da Vercel repete build e testes antes de promover a main. O endereço da API pode variar por ambiente por meio de PUBLIC_API_URL. O banco e o canal de sensores permanecem serviços externos configurados nas respectivas contas.

# 3 Dados e segurança

A API mantém os documentos de clientes cifrados com Fernet e as senhas de usuários em hash bcrypt. O token JWT identifica o perfil e a organização. O produtor consulta o painel; o analista também consulta o histórico; o administrador gerencia usuários dentro da sua organização. O README registra uma limitação: validar o vínculo a uma organização por convite é uma melhoria para o cadastro público.

Segredos de execução ficam no Render; o GitHub recebe apenas o segredo de deploy do serviço. O pipeline tem permissão de leitura sobre o código. O usuário SQL da API precisa de acesso às tabelas do projeto. Hoje a inicialização cria tabelas; separar migração e operação permitirá retirar a permissão de criação da conta de execução.

**Recuperação.** No Supabase Free, a equipe precisa exportar o banco, proteger a cópia fora do projeto e testar a restauração em banco separado. A chave Fernet deve ser preservada separadamente para recuperar os documentos. A política proposta é uma exportação semanal e antes de migrações. No Pro, o provedor disponibiliza cópias diárias dos últimos sete dias. Uma restauração real e a rotina de exportação da equipe ainda precisam ser comprovadas.

\newpage

# 4 Monitoramento e escalabilidade

A consulta pública à rota de saúde retornou o resultado da Figura 2. No primeiro acesso apareceu a tela de inicialização do Render. Depois, a API respondeu. A rota testa a disponibilidade do processo; um banco sem conexão ou um sensor sem leituras novas requer verificações próprias. Para a apresentação, registrar o horário de uma chamada a /health e localizar a requisição correspondente em Logs no serviço do Render.

**Figura 2 – Resposta observada na API pública**

![](saude.jpg){width=48%}

Fonte: consulta a [vidsense-back.onrender.com/health](https://vidsense-back.onrender.com/health), 3 dez. 2026. Os logs privados do serviço dependem de acesso ao painel da equipe.

O painel atualiza aproximadamente a cada 30 segundos enquanto a aba está ativa. Dez abas simultâneas geram cerca de 20 ciclos de atualização por minuto; cem abas geram 200. Uma tela pode consultar várias rotas por ciclo. A quantidade de medições enviadas por um sensor permanece ligada ao seu intervalo de coleta. O custo de atender leitores e a quantidade de linhas medidas crescem por razões diferentes.

O site estático pode atender leitores pela rede de distribuição da Vercel. Na API, medir latência, erros e conexões ao banco antes de aumentar a instância do Render. Se for necessário usar réplicas, centralizar o limitador de requisições e dimensionar o pool de conexões. Consultas frequentes à mesma leitura são candidatas a cache curto. Separar a ingestão do atendimento ao usuário diminui o trabalho repetido.

# 5 Estimativa mensal

Para representar uma demonstração acadêmica, adotaram-se 10 usuários e 1 sensor no cenário-base e 100 usuários e o mesmo sensor no cenário ampliado. São hipóteses de dimensionamento. A equipe não forneceu a fatura nem as métricas privadas. Os valores estão em dólares, sem tributos, excedentes ou domínio próprio.

| Serviço | Base: 10 usuários | Ampliação: 100 usuários |
|---|---:|---:|
| Vercel Hobby, uso acadêmico | US$ 0 | US$ 0 |
| API Render | Free · US$ 0 | Starter · US$ 7 |
| Supabase PostgreSQL | Free · US$ 0 | Pro, um Micro · US$ 25 |
| ThingSpeak, uso acadêmico dentro da franquia | US$ 0 | US$ 0 |
| **Total por mês** | **US$ 0** | **US$ 32** |

A ampliação orça uma API continuamente disponível e backups diários. A troca de plano é uma escolha de disponibilidade. Se a carga ainda couber nas franquias e a suspensão for aceitável, dez vezes mais usuários podem continuar no cenário gratuito.

\newpage

**Figura 3 – Preço de referência para o banco no cenário-base**

![](gratuito.jpg){width=82%}

Fonte: Supabase, página oficial de preços, 3 dez. 2026. A calculadora de computação oferece os planos pagos; a tarifa do plano Free é apresentada no quadro de planos.

**Figura 4 – Cálculo para o banco no cenário com dez vezes mais usuários**

![](estimativa.jpg){width=100%}

Fonte: Supabase, calculadora oficial de computação, 3 dez. 2026. Um projeto Micro soma US$ 10 de computação aos US$ 25 de assinatura e recebe US$ 10 de crédito. O subtotal do banco é US$ 25 por mês. Os US$ 7 da API são somados separadamente pela tarifa Starter do Render.

# 6 Dificuldades e próximos passos

A separação entre a interface e a API exigiu configurar a origem pública em CORS. O repositório documenta a variável e a aplicação distingue dados antigos, simulados e atuais. No teste público, o primeiro acesso aguardou a retomada da instância gratuita. Para a banca, abrir a API antes de demonstrar o painel e mostrar o horário da última leitura.

O próximo marco de validação é associar o segredo do Render, integrar os arquivos por pull request, conferir o SHA publicado e registrar a execução e os logs. Os dois testes novos do frontend passaram em verificação local com os recursos da tela de login. A execução pública citada na seção 2 corresponde à versão anterior do workflow.

\newpage

# 7 Contribuição dos integrantes

O quadro reproduz a divisão de responsabilidades declarada pela equipe no pitch do VidSense. A autoria de mudanças específicas pode ser consultada nos commits e pull requests associados a cada conta.

| Integrante | Responsabilidade declarada no projeto |
|---|---|
| Mateus Henrique | Backend: camada que recebe as consultas do painel e fornece os dados do sistema. |
| Bernado dos Santos | Product Owner: organização das prioridades do produto a partir das necessidades do produtor. |
| Gustavo Bezerra | IoT: dispositivo de campo e comunicação das leituras dos sensores. |
| Rafael Henrique | DevOps: fluxo de publicação da aplicação e integração entre os serviços. |
| Bruno Augusto | Design de interface: apresentação visual das informações para o produtor. |
| André Luis | Frontend: telas e navegação do painel web. |

# Referências

GRUPO 02. *VidSense: observação agroambiental sensorizada, inteligente e sustentável*. Pitch do Projeto Integrador, turma 45, 2026.

GRUPO 02. *Código e histórico do VidSense*. GitHub, 2026. [Backend](https://github.com/PI-2026-2-Vinicola-grupo-2/VidSense-Back), [frontend](https://github.com/PI-2026-2-Vinicola-grupo-2/VidSense-Front) e [firmware](https://github.com/PI-2026-2-Vinicola-grupo-2/Vinicola-IoT). Acesso em 3 dez. 2026.

MACIEL, Ronierison. *Projeto Integrador: Computação em Nuvem*. Enunciado da entrega final, 2026.

RENDER. *Pricing; Deploy Hooks*. [Preços](https://render.com/pricing) e [publicação por hook](https://render.com/docs/deploy-hooks). Acesso em 3 dez. 2026.

SUPABASE. *Pricing & Fees; Database Backups*. [Calculadora](https://supabase.com/pricing) e [documentação de backup](https://supabase.com/docs/guides/platform/backups). Acesso em 3 dez. 2026.

VERCEL. *Pricing; Deploying Git Repositories*. [Planos](https://vercel.com/pricing) e [integração Git](https://vercel.com/docs/git). Acesso em 3 dez. 2026.

MATHWORKS. *ThingSpeak licensing*. [Condições de uso](https://thingspeak.mathworks.com/prices/thingspeak_student). Acesso em 3 dez. 2026.
