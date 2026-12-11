# Histórico de versões

## 5.1.0 — artefatos editáveis e formatados, recuperação de erros e registro de erros

**Erros de modelos**
- **Conversa ajustada ao tamanho do modelo**: antes de enviar, o Casa GPT estima o tamanho da conversa e, se passar do limite do modelo (ex.: Groq · Allam 2 7B, com 4.096 tokens), corta trechos antigos longos, descarta as mensagens mais antigas, usa instruções curtas e, por último, corta a mensagem gigante. Se o provedor ainda reclamar ("Please reduce the length…", "request too large…"), encurta mais e tenta de novo (até 2 vezes). A resposta mostra uma nota quando houve ajuste.
- **Novas tentativas automáticas** em falhas passageiras (limite de uso, "temporarily rate-limited upstream", filtro de segurança fora do ar, "No worker", erro 5xx): espera alguns segundos e tenta de novo (até 2 vezes, respeitando o `Retry-After`). Não repete se a falha já demorou mais de 40 s nem se a resposta já começou.
- **Explicação em português** abaixo de cada erro (sem saldo, chave recusada, limite grátis, filtro fora do ar, conversa grande demais) e botão **Tentar com …**, que refaz a resposta com um modelo que respondeu há pouco.
- **Registro de erros** (`data/logs/erros.jsonl`): cada falha de modelo (com usuário, provedor, modelo, modo, tentativas e ajustes), erro do servidor e erro da interface vira uma linha JSON; chaves e senhas são mascaradas; o arquivo gira aos 5 MB. Configurações → **Erros** (administrador): lista com filtros e busca, os modelos que mais falharam em 7 dias, baixar e apagar.

**Artefatos**
- Novos tipos: **apresentação** (slides 16:9 com capa, navegação, miniaturas e modo **Apresentar** em tela cheia) e **planilha** (grade com fórmulas: `=B2*C2`, `=SOMA(D2:D9)`, `=MEDIA()`, `MIN`, `MAX`, `CONT`, `ARRED`, `SE`).
- **Temas de cores** (azul, verde, roxo, laranja, vinho, grafite, oceano) para documentos, apresentações e planilhas: a visualização é como papel/slide formatado e os arquivos baixados saem com as mesmas cores. A IA pode escolher o tema (`tema:`) e você troca no painel.
- **Edição visual** como no Claude: documentos e slides com barra de formatação (títulos, negrito, itálico, listas, destaque, tabela, link), sem precisar mexer em Markdown; planilhas célula a célula (com linhas e colunas novas); páginas HTML com **edição do texto direto na página** (os scripts ficam pausados e voltam ao salvar). Continua dando para editar o código/Markdown/CSV.
- **Baixar em vários formatos, já formatados**: documento → Word (.docx), PDF, HTML, PNG, Markdown; apresentação → PowerPoint (.pptx), PDF (um slide por página), HTML apresentável, PNG do slide; planilha → Excel (.xlsx, com fórmulas, cabeçalho colorido, filtros e coluna congelada), CSV, PDF, HTML, PNG; página → HTML, PDF, PNG; diagrama → SVG, PNG; gráfico → PNG, JSON. O PDF usa a janela de impressão do navegador ("Salvar como PDF").

**Outros**
- **Favicon** e ícones do Casa GPT (aba do navegador, tela inicial do celular) e manifesto para instalar como aplicativo.
- Testes: 77 no total.

## 5.0.0 — versão final: saúde dos modelos e revisão geral

**Modelos que não funcionam**
- **Saúde dos modelos**: o Casa GPT anota se cada modelo respondeu ou falhou (automaticamente, a cada conversa). Falhas permanentes (modelo removido pelo provedor, sem saldo, só disponível por outra API, chave inválida) escondem o modelo do seletor por 24 horas; limites de uso e lentidão só ganham o selo "instável". Modelos que responderam ganham ✓.
- Seletor: opção "Ocultar modelos com falha" (ligada por padrão) e botão **Testar todos os modelos…** (administrador), que manda uma mensagem curta a cada modelo e atualiza os selos. O ChatGPT não entra no teste (já foi conferido: os 8 modelos respondem).

**Correções da revisão geral**
- Servidor: não cai mais quando o Codex encerra antes de ler a mensagem; fechar a aba durante a leitura de anexos interrompe a geração; erros depois do início da resposta aparecem na conversa em vez de sumirem; cancelar e refazer o login do ChatGPT, ou desligar e religar o acesso remoto depressa, não deixa mais processos órfãos; envios simultâneos de arquivos a um projeto não se perdem; uma falha passageira ao ler o users.json (sincronização do Drive) não desconecta mais todo mundo; páginas com "%" no endereço passam a ser lidas.
- Segurança: a leitura de páginas pelo modelo bloqueia endereços IPv6 que escondem um IPv4 local (ex.: `[::ffff:127.0.0.1]`); o terminal do Modo Agente não cria mais links (que poderiam apontar para fora da pasta) e encerra processos deixados em segundo plano; anexos que não são imagem ou PDF são baixados, nunca abertos como página; imagens externas com endereço suspeito só aparecem com um clique; importação de skills por .zip limita o tamanho descompactado; o bloqueio por senhas erradas agora é por endereço e crescente, e não impede quem acerta a senha.
- Interface: editar um conector sem redigitar o segredo não o apaga mais; a conversa por voz não para sozinha depois de um silêncio ou de uma falha na voz, e avisa quando o navegador não reconhece fala; Enter duas vezes não cria duas conversas; editar uma mensagem antiga não leva junto os anexos e o rascunho da caixa de texto; abrir um assistente durante uma resposta não altera a conversa atual; o painel de artefatos não volta para "Código" a cada trecho recebido; os indicadores "Aguardando…" das Configurações não travam mais; o botão Enviar funciona com o ditado em andamento.
- Testes: 70 no total.

## 4.3.1 — voz mais natural

- **Voz neural opcional** (Configurações → Geral → Voz neural): síntese de fala por provedor com `/audio/speech` (OpenAI `gpt-4o-mini-tts`, que aceita tom e português do Brasil, ou `tts-1`). A fala é pedida por frases, com pré-carregamento, sem pausas entre elas; se o provedor falhar, volta sozinho para a voz do navegador.
- **Personalização → Voz** (para cada pessoa): motor (automático, neural ou navegador), escolha da voz do navegador, velocidade e botão "Ouvir exemplo". A escolha automática agora prefere vozes naturais/premium/Google.
- Testes: 66 no total.

## 4.3.0 — voz, uso e custo, agendamentos, projetos em pastas

- **Projetos como pastas**: na barra lateral cada projeto abre e fecha como uma pasta, com as conversas dele logo abaixo (como no ChatGPT e no Claude), botão + para começar uma conversa dentro do projeto e "Ver todas" quando passam de 8. A pasta do projeto da conversa aberta abre sozinha.
- **Respostas faladas** (botão Falar) e **Conversa por voz** contínua: você fala, uma pausa envia, a resposta é lida em voz alta (voz do navegador, nada sai do computador) e o microfone volta sozinho. Código, links e fórmulas não são lidos.
- **Uso e custo** (Configurações → Uso, para todos): respostas e tokens por modelo e por dia; o administrador informa o preço por milhão de tokens para ver o custo estimado. O ChatGPT pela conta aparece como assinatura.
- **Tarefas agendadas** (Configurações → Agendamentos, para todos): diárias, em dias da semana ou a cada N minutos; o resultado vai para uma conversa nova com a etiqueta "agendada". Só conversa (sem Modo Agente e sem conectores). Botão "Rodar agora".
- **Seletor de modelos com filtros**: por onde roda (Local ou Remoto), por nível de inteligência (Máxima, Equilibrada, Rápida; estimado pelo nome do modelo) e por provedor. Cada modelo mostra o nível e, se for o caso, "local". Os filtros ficam salvos.
- Conectores: modelos "Google Drive" e "Google Docs" (experimentais; exigem token OAuth do Google, que dura cerca de 1 hora).
- Usuários comuns agora abrem Configurações só para Uso e Agendamentos.
- Testes: 62 no total.

## 4.2.0 — conectores, pesquisa profunda e imagens

- **Pesquisa profunda** (botão na caixa de mensagem): planeja consultas, pesquisa na internet, lê várias páginas, aprofunda lacunas e entrega um relatório em artefato com citações [1], [2] e lista de fontes. Funciona com qualquer modelo.
- **Conectores (MCP)**, só para administradores e só com o ChatGPT: Configurações → Conectores (modelo Notion, comando local ou endereço https). Segredos ficam em `data/connectors.json` (acesso restrito), nunca voltam ao navegador e vão ao Codex por variável de ambiente. Botão "Conectores" liga o uso por mensagem; o modelo é instruído a pedir confirmação antes de alterar dados.
- **Geração de imagens** com `/imagem descrição`, por qualquer provedor compatível com `/images/generations` (Configurações → Geral). Sem chave configurada, o app explica o que falta.
- **Corrigido: o Modo Agente não conseguia criar arquivos** ("ferramentas do servidor MCP não disponíveis"). O Codex precisa do "code_mode_host" para chamar ferramentas MCP; ele estava desligado fora da busca na internet.
- Testes novos (conectores com um servidor MCP de teste, pesquisa profunda, imagens): 56 no total.

## 4.1.0 — skills e assistentes

- **Skills** no formato `SKILL.md` (importe `.md` ou `.zip`) e comandos `/nome-da-skill` na caixa de mensagem, com menu ao digitar `/`.
- **Assistentes personalizados**: instruções, skills, cor e modelo preferido; conversas ficam ligadas ao assistente.
- **Modelos prontos**: engenharia elétrica, relatório técnico, resumo de livro, revisor de texto, e-mail profissional, ata de reunião, explicação passo a passo.
- Biblioteca em ⌘K → "Assistentes e skills" e atalho na barra lateral.

## 4.0.0 — artefatos

- **Painel de artefatos**: páginas HTML, documentos, código, gráficos, diagramas e figuras abrem ao lado da conversa, com Visualizar/Código, Copiar, Baixar e Tela cheia.
- **Edição e versões**: edite à mão e salve como nova versão; a IA vê a sua edição na mensagem seguinte. Navegação entre versões (‹ v2/3 ›).
- **Execução isolada** das páginas (iframe em sandbox, sem acesso ao programa, e sem rede de dados).
- O painel abre sozinho enquanto a IA escreve o artefato; artefatos entram no .zip de códigos; ramificar a conversa leva as edições junto.
- Testes novos para artefatos (41 testes no total).

## 3.8.0 — projetos, memória, organização, usuários e banco de dados

- **Projetos**: instruções próprias, arquivos de referência e conversas agrupadas. Nova conversa dentro de um projeto já segue as instruções dele.
- **Personalização e memória**: "o que saber sobre você", "como responder" e uma lista de fatos que você controla (adicionar, editar, ligar/desligar; botão "Lembrar" nas suas mensagens).
- **Organização das conversas**: arquivar, etiquetas, mover para projeto; busca dentro do texto das mensagens, com trecho encontrado.
- **Refazer e comparar**: a resposta anterior vira uma versão (‹ 1/2 ›), com "Outro modelo", "Comparar versões" lado a lado e "Usar esta versão".
- **Ramificar** uma conversa a partir de qualquer mensagem.
- **Paleta de comandos** (⌘/Ctrl + K) e atalhos (⌘/Ctrl + ⇧ + O nova conversa). Antes, ⌘/Ctrl + K era "nova conversa".
- **Senhas em hash** (scrypt com sal): as senhas do `users.json` são convertidas sozinhas na primeira leitura.
- **Tela de Usuários** nas Configurações (criar, redefinir senha, Agente, administrador, excluir) e **Minha conta** para cada pessoa trocar a própria senha.
- **Banco SQLite** no lugar de um arquivo por conversa, com importação automática das conversas antigas (guardadas em `data/chats-v3.7-backup/`) e cópia diária em `data/backups/`.
- **Testes automáticos** (`npm test`): login, banco, projetos, fórmulas, gráficos e um teste de ponta a ponta.
- `App.jsx` dividido em partes (barra lateral, mensagens, caixa de envio, janelas).
- Corrigido: a barra de ferramentas da caixa de mensagem sobrepunha o nome do modelo em telas médias.
- Requisito: Node.js 22.13 ou superior (o SQLite vem embutido).

## 3.7.0 — fórmulas, gráficos, figuras, imagens e ditado por voz

- **Fórmulas e equações**: além de `$…$` e `$$…$$`, agora aparecem os formatos que o ChatGPT e outros modelos costumam usar (`\( … \)`, `\[ … \]`, `\begin{align}`, `$$` numa linha só, blocos ```` ```math ````). Passo a passo alinhado, resultado em destaque (`\boxed`), química (`\ce{H2O}`) e atalhos como `\sen`, `\tg` e `\R`. Valores em dinheiro ("R$ 10 e R$ 20") não viram mais fórmula.
- **Gráficos** (bloco ```` ```grafico ````): linha, barras, barras horizontais, área, pizza, rosca, dispersão e radar, e **gráficos de funções** (ex.: `x^2-5*x+6`, `sen(x)`) com raízes, vértices e interseções marcados. Aceita nomes em português ou inglês e o formato do Chart.js. Botões para baixar em PNG e ver o código.
- **Diagramas** (bloco ```` ```mermaid ````): fluxogramas, sequências, linhas do tempo, mapas mentais. Baixar em SVG.
- **Figuras e esquemas técnicos** (bloco ```` ```svg ````): geometria, diagrama de corpo livre, vigas, circuitos simples. A figura vira imagem: scripts dentro dela nunca rodam.
- **Imagens** na resposta (`![descrição](endereço)`): carregam sem revelar o endereço do Casa GPT ao site de origem; clique para ampliar; aviso quando a imagem não abre. No modo Agente, imagens e gráficos gerados na pasta (ex.: matplotlib) aparecem na conversa.
- Leitura de páginas da internet passa a trazer as imagens com descrição (sem ícones e rastreadores), para o modelo poder mostrá-las.
- Os modelos recebem instruções curtas sobre esses formatos (todos os provedores).
- **Ditado por voz**: botão de microfone ao lado do Enviar. Usa o reconhecimento de voz do navegador (Chrome, Edge, Safari) com o texto aparecendo ao vivo; comandos falados "vírgula", "ponto final", "ponto de interrogação", "nova linha", "novo parágrafo". Em navegadores sem esse recurso (Firefox, Brave), grava e transcreve no servidor com o Whisper da Groq, usando a chave já configurada.
- Bibliotecas de gráficos, cálculo e diagramas só carregam quando uma resposta usa esses recursos.

## 3.6.0 — acesso à internet

- Novo botão **Internet** (globo) na barra de mensagem, ao lado do Esforço: com ele ligado, o modelo pesquisa na internet e lê páginas, PDFs e documentos do Office para responder, citando os links usados.
  - ChatGPT pela sua conta: usa a busca da própria OpenAI. O terminal e a execução de código continuam desligados.
  - Groq, Gemini, OpenRouter, FreeLLM API e Ollama (modelos que aceitam ferramentas): ferramentas do Casa GPT `web_search` (DuckDuckGo, com o Bing de reserva) e `read_url` (páginas, PDF, Word, Excel…, em partes de 15 mil caracteres).
  - Modelos que não aceitam ferramentas respondem sem internet e a conversa avisa ("sem internet").
  - As pesquisas aparecem ao vivo em **Ações (N)** ("Pesquisou…", "Leu…") e a resposta mostra "internet".
  - Vale também no modo Agente (respeitando a opção de internet das Configurações).
- Segurança: só endereços públicos (rede local, `localhost` e `file://` bloqueados, inclusive em redirecionamentos), identificação genérica do leitor e nada além da consulta é enviado aos buscadores.
- Pesquisas repetidas em 15 minutos usam cache, com intervalo mínimo entre pesquisas para evitar bloqueio.
- Agente e internet em provedores com limite pequeno (ex.: Groq gratuito): quando o pedido fica grande demais, os resultados são resumidos e o pedido é refeito; chamadas de ferramenta malformadas são repetidas.
- Celular: modelo, Esforço e Internet cabem na mesma linha.

## 3.5.0 — esforço de raciocínio e login do ChatGPT

- Novo botão **Esforço** na barra de mensagem, ao lado do modelo: escolhe quanto o modelo pensa antes de responder (Sem raciocínio, Mínimo, Baixo, Médio, Alto, Muito alto, Máximo, Ultra). Só aparece nos modelos que aceitam o ajuste e mostra apenas os níveis de cada um.
  - ChatGPT pela sua conta: os níveis e o padrão vêm do próprio ChatGPT para cada modelo (até Ultra).
  - Groq (GPT OSS, Qwen), Gemini, OpenRouter (modelos que anunciam raciocínio), Ollama (Qwen e outros com raciocínio) e FreeLLM API.
  - A escolha fica salva para cada modelo e aparece na resposta ("esforço alto"). Vale também no modo Agente.
  - Se o provedor recusar o nível escolhido, a resposta é refeita no padrão do modelo e a conversa avisa.
- Login do ChatGPT: novo botão **Entrar pelo navegador (neste computador)**, sem código de dispositivo (retorno para `127.0.0.1:1455`).
- Quando o ChatGPT recusa o código de dispositivo ("Ative o login com código de dispositivo…"), a tela explica o motivo e mostra as duas saídas: ativar a opção em chatgpt.com → Configurações → Segurança ou entrar pelo navegador.
- Celular: modelo e esforço passam para uma segunda linha da barra quando não cabem.

## 3.4.0 — modo Agente: código e chat que manipulam arquivos

- Novo seletor de modo no campo de mensagem: **Chat**, **Programador** e **Agente**.
- **Modo Agente**: a IA lista, lê, cria, edita, move e apaga arquivos, procura texto, executa comandos (Python, Node, npm, git…), cria documentos Word/Excel/PowerPoint/PDF/LibreOffice e baixa arquivos, numa pasta de trabalho exclusiva de cada conversa.
- Ações ao vivo em cada resposta (**Ações (N)**), com comando, saída e erros.
- Painel **Arquivos**: árvore da pasta, pré-visualização de texto e imagens, baixar arquivo/pasta/tudo em .zip, apagar e enviar arquivos.
- Comandos rodam num **sandbox do macOS**: só escrevem na pasta da conversa, sem ler outras pastas, abrir apps, usar AppleScript, área de transferência, Keychain ou serviços locais.
- Funciona com Groq, Gemini (com as assinaturas de raciocínio exigidas pelo Google), OpenRouter, FreeLLM API, Ollama e ChatGPT pela sua conta (ferramentas entregues ao Codex por um servidor MCP local).
- Espera e tenta de novo sozinho quando o provedor está ocupado ou no limite por minuto; resultados antigos de ferramentas são resumidos para economizar tokens.
- Permissão por usuário: administradores por padrão; outros com `"agente": true` no `users.json`. Opções em **Configurações → Geral → Modo Agente** (comandos e internet).

## 3.3.0 — arquivos, programas e ChatGPT

- **PDF digitalizado agora é lido**: OCR automático (português e inglês) quando as páginas são imagens. Antes, esses PDFs chegavam vazios ao modelo.
- Novos formatos: Word antigo (.doc), Excel (.xlsx/.xls/.xlsm/.xlsb), PowerPoint (.pptx), LibreOffice (.odt/.ods/.odp/.odg), RTF, EPUB e .zip de projetos; texto de imagens por OCR; arquivos de texto do Windows com acentos.
- Até 20 arquivos por mensagem, 50 MB cada; progresso da leitura aparece na conversa; nomes de arquivo com acento corrigidos.
- **Modo programador** (`</>`): código completo, um arquivo por bloco, README e dependências.
- Downloads: botão Baixar em cada bloco de código; respostas e conversas em Word, LibreOffice, PDF, PowerPoint, Excel/Calc e Markdown; projeto com todos os códigos da conversa em .zip.
- **ChatGPT pela sua conta** (sem chave de API), via Codex oficial da OpenAI, com login próprio do Casa GPT (separado do app Codex) e todas as ferramentas desligadas.

## 3.2.0 — acesso de qualquer lugar

- Interruptor **Configurações → Geral → Acesso de qualquer lugar**: cria um túnel Cloudflare com endereço HTTPS público (`https://….trycloudflare.com`), sem abrir portas no roteador e sem conta.
- O endereço aparece nas Configurações, no terminal e em `data/endereco-publico.txt`; o túnel religa sozinho se cair e volta ligado quando o programa reinicia.
- Contas com senha padrão não entram de fora; bloqueio global de logins remotos após muitas falhas.
- Proteção de host/origem adaptada ao túnel (aceita só o endereço ativo do túnel).
- `start.command` impede o Mac de dormir enquanto o programa está aberto.

## 3.1.0 — login com usuário e senha

- Tela de login: todo acesso (local ou pelo site) exige usuário e senha.
- Usuários em `users.json` na pasta do programa (fora do Git), editável a qualquer momento; mudanças valem no próximo login, sem reiniciar.
- Trocar a senha ou remover um usuário encerra as sessões abertas dele.
- Cada usuário vê apenas as próprias conversas; só administradores (`"admin": true`) alteram Configurações.
- Sessões de 30 dias guardadas só como hash; bloqueio de 60 s após 5 senhas erradas.
- Botão de sair e nome do usuário na barra lateral.

## 3.0.0 — site no GitHub Pages + programa local

- Site público em https://jesuspity.github.io/CasaGPT/ que troca mensagens com o programa rodando no seu computador (http://127.0.0.1:3210). Conversas, arquivos e chaves continuam só na sua máquina.
- Tela de conexão no site: baixar o programa, iniciar e informar o endereço local.
- Segurança: o programa só aceita pedidos de origens autorizadas (o site oficial e o próprio localhost); demais sites recebem 403. Proteção contra DNS rebinding e suporte a Private Network Access do Chrome.
- Lista de sites autorizados editável em Configurações → Geral.
- Seletor de modelo também na barra de mensagem.
- Código hospedado em https://github.com/jesuspity/CasaGPT com publicação automática do site (GitHub Actions).
- Versão 2 preservada em `backup-v2/` e na tag `v2.0.0`.

## 2.0.0 — provedores diretos, sem OpenCode

- O backend conversa diretamente com APIs compatíveis com OpenAI; não depende mais do OpenCode.
- Provedores pré-configurados: FreeLLM API (local), OpenRouter, Groq, Google AI Studio, FreeModel, Ollama, OpenAI, Anthropic, DeepSeek, Mistral, Cerebras, Together e xAI, além de provedores personalizados.
- Tela de Configurações com ativação, URL, chave (de `apis.json` ou manual), filtros, modelos extras e teste de conexão por provedor.
- Chaves lidas de `apis.json`, nunca enviadas ao navegador.
- Tudo em uma única porta (3210), com `start.command` / `start.bat`.
- Conversas e anexos salvos em `data/`; fixar, exportar em Markdown, editar pergunta, refazer resposta.
- Seletor de modelos com busca e favoritos; exibição do raciocínio e do modelo que atendeu.
- Extração de texto de PDF e Word; imagens enviadas a modelos com visão; arrastar e soltar.
- Atalhos ⌘K (nova conversa) e ⌘, (configurações).
- Versão 1 preservada em `backup-v1/`.

## 0.2.0 — correção de conexão e suporte a vários provedores

- Campo de mensagem e anexos continuam disponíveis mesmo antes de conectar um modelo.
- O seletor passa a listar modelos de todos os provedores conectados ao OpenCode.

## 0.1.0

- Primeira versão da interface local.
