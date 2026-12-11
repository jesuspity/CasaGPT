# Casa GPT v4.0

Chat no estilo ChatGPT que conversa **diretamente** com vários provedores de IA (ChatGPT pela sua conta, FreeLLM API, OpenRouter, Groq, Google AI Studio, Ollama e outros), lê PDFs (inclusive digitalizados), arquivos do Office e do LibreOffice, gera programas e documentos para baixar, **pesquisa na internet**, mostra **fórmulas, gráficos, diagramas, figuras e imagens**, aceita **ditado por voz** e, no **modo Agente**, cria, edita e executa arquivos numa pasta de trabalho de cada conversa.

**Duas formas de abrir, o mesmo programa:**

| | Endereço | Onde roda |
|---|---|---|
| 🌐 Site | **https://jesuspity.github.io/CasaGPT/** | A interface vem do GitHub Pages e troca mensagens com o programa no seu computador |
| 💻 Local | http://127.0.0.1:3210 | Interface e programa no seu computador |

Em ambos os casos, **conversas, anexos e chaves de API ficam só no seu computador**. O site é apenas a janela: ele fala com `http://127.0.0.1:3210` direto do seu navegador, sem passar por nenhum servidor na internet.

```text
Navegador (site no GitHub Pages)
        │  fetch http://127.0.0.1:3210/api/...
        ▼
Programa Casa GPT (Node.js, no seu computador) ── chaves do apis.json
        │
        ▼
FreeLLM API · OpenRouter · Groq · Google AI Studio · Ollama · ...
```

> Versões anteriores: tags [`v1.0.0`](https://github.com/jesuspity/CasaGPT/tree/v1.0.0) e [`v2.0.0`](https://github.com/jesuspity/CasaGPT/tree/v2.0.0) no GitHub (e pastas locais `backup-v1/`, `backup-v2/`).

## Acesso de qualquer lugar (celular, trabalho, viagem)

1. Instale o `cloudflared` (uma vez): `brew install cloudflared` (macOS) ou `winget install Cloudflare.cloudflared` (Windows).
2. **Troque as senhas padrão** no `users.json` — contas com senha padrão são recusadas de fora.
3. Entre como admin → **Configurações → Geral → Acesso de qualquer lugar** → ligue.
4. Use o endereço `https://….trycloudflare.com` exibido (também salvo em `data/endereco-publico.txt`) em qualquer navegador.

Observações:
- O computador precisa estar ligado e com o programa aberto. O `start.command` evita que o Mac durma sozinho, mas fechar a tampa do notebook ainda desliga o acesso.
- O endereço **muda a cada reinício** do programa (túnel gratuito, sem conta). Para um endereço fixo, use um túnel nomeado da Cloudflare (requer conta e domínio) ou o Tailscale Funnel.
- Por baixo do túnel, o programa continua escutando só em `127.0.0.1`; nenhuma porta é aberta no roteador.

## Usuários e senhas

O programa pede login. Os usuários ficam em **`users.json`**, na pasta do programa (criado automaticamente a partir de `users.example.json` na primeira execução e nunca enviado ao GitHub):

```json
{
  "usuarios": [
    { "usuario": "admin", "senha": "CasaGPT@2026", "nome": "Administrador", "admin": true },
    { "usuario": "familia", "senha": "Familia@2026", "nome": "Família", "admin": false },
    { "usuario": "convidado", "senha": "Convidado@2026", "nome": "Convidado", "admin": false }
  ]
}
```

- **As senhas são guardadas em hash** (scrypt, com sal): na primeira vez que o programa lê o `users.json`, ele troca cada senha escrita em texto por um código que ninguém consegue desfazer. Você não precisa fazer nada, e quem abrir o arquivo (ou uma cópia dele) não vê as senhas.
- **Gerenciar pelo próprio programa:** Configurações → **Usuários** (só administradores) cria usuários, define nova senha, libera o modo Agente, promove a administrador e exclui. Cada pessoa troca a própria senha em **Minha conta** (ícone de chave na barra lateral).
- Também dá para editar o arquivo à mão: escreva a senha comum no campo `senha` e, ao ler o arquivo, o programa a converte em hash. Vale no próximo login, sem reiniciar.
- **Troque as senhas padrão** (a tela Usuários marca quem ainda usa "senha padrão"; elas não entram de fora de casa).
- Trocar a senha ou remover um usuário desconecta as sessões abertas dele.
- Esqueceu uma senha? Um administrador define outra em Configurações → Usuários. Se esquecer a do único administrador, apague o `users.json` (ele é recriado com as contas padrão) ou escreva uma senha nova no campo `senha`.
- `"admin": true` permite alterar Configurações (provedores e chaves). Cada usuário vê só as próprias conversas.
- `"agente": true` libera o **modo Agente** para um usuário comum (administradores já têm por padrão). Exemplo: `{ "usuario": "eletrica", "senha": "…", "nome": "Elétrica", "admin": false, "agente": true }`.
- Conversas criadas antes do login existir ficam com os administradores.
- 5 senhas erradas seguidas bloqueiam novas tentativas por 60 s.

## Usar pelo site

1. Baixe o programa ([.zip](https://github.com/jesuspity/CasaGPT/archive/refs/heads/main.zip)) ou `git clone https://github.com/jesuspity/CasaGPT.git`.
2. Coloque seu `apis.json` na pasta (veja abaixo) e inicie: `start.command` (macOS), `start.bat` (Windows) ou `npm install && npm run app`.
3. Abra https://jesuspity.github.io/CasaGPT/. Se o navegador perguntar sobre acesso à rede local, clique em **Permitir**.

Navegadores: Chrome, Edge, Brave e Firefox funcionam. O **Safari** bloqueia sites HTTPS de acessar `127.0.0.1`; nele, use o endereço local.

### Segurança

O programa só aceita pedidos vindos do site oficial e do próprio `localhost`. Qualquer outro site que tente usar seu programa recebe **403**. Se você hospedar a interface em outro domínio, autorize-o em **Configurações → Geral → Sites autorizados** ou com `CASA_ALLOWED_ORIGINS=https://meu.site npm start`.

### Formato do `apis.json`

```json
{
  "openrouter": { "api_key": "sk-or-..." },
  "groq": { "api_key": "gsk_..." },
  "google_ai_studio": { "api_key": "..." },
  "freellmapi": { "api_key": "freellmapi-..." }
}
```

O arquivo está no `.gitignore` e nunca é enviado ao GitHub.

## ChatGPT pela sua conta (sem chave de API)

O provedor **ChatGPT (sua conta)** usa o login da sua assinatura do ChatGPT (Plus, Pro, Business…), pela ponte oficial da OpenAI (Codex CLI, instalado junto com o programa pelo `npm install`).

1. Entre como admin → **⚙ Configurações → Provedores → ChatGPT (sua conta)** → **Entrar com o ChatGPT**.
2. Abra o endereço mostrado (auth.openai.com), entre na sua conta e digite o código exibido. Funciona também pelo celular.
3. Os modelos da sua assinatura (ex.: GPT-6.2-Sol, GPT-6.2-Astra) aparecem no seletor.

> **"Ative o login com código de dispositivo…"**: o ChatGPT vem com esse tipo de login desligado. Duas saídas:
> - Abra [chatgpt.com → Configurações → Segurança](https://chatgpt.com/#settings/Security), ative o **login com código de dispositivo para o Codex** e clique em **Entrar com o ChatGPT** de novo (funciona de qualquer lugar); ou
> - No próprio computador onde o Casa GPT roda, use **Entrar pelo navegador (neste computador)**: abre a página de login da OpenAI e o retorno vai para `127.0.0.1:1455`, sem mudar nada na conta. Pelo celular ou pelo endereço público isso não funciona.

- O login do Casa GPT fica em `~/.casagpt/codex-home`, **separado** do app Codex do computador e fora do Google Drive. Se um novo login for cancelado ou falhar, o anterior é restaurado.
- As ferramentas próprias do Codex (terminal, navegador, plugins) ficam **desligadas** e ele roda em modo somente leitura. Nos modos Chat e Programador o ChatGPT só responde texto. No **modo Agente** ele recebe as ferramentas do Casa GPT (as mesmas dos outros provedores, pela pasta de trabalho da conversa e pelo sandbox).
- O uso conta nos limites da sua assinatura. A resposta chega inteira ao final (sem efeito de digitação).

## Arquivos que o programa lê

Até **20 arquivos por mensagem, 50 MB cada** (clipe, arrastar e soltar, ou colar):

| Tipo | Formatos |
|---|---|
| PDF | com texto ou **digitalizado** (OCR em português e inglês, automático quando a página é imagem) |
| Microsoft Office | Word (.docx, .doc), Excel (.xlsx, .xls, .xlsm, .xlsb), PowerPoint (.pptx) |
| LibreOffice / OpenDocument | Writer (.odt), Calc (.ods), Impress (.odp), Draw (.odg) |
| Outros documentos | RTF, EPUB, CSV/TSV, Markdown, HTML |
| Imagens | enviadas aos modelos com visão; o texto da imagem também é lido por OCR |
| Código | dezenas de linguagens, e **.zip** de projetos (lista os arquivos e lê o código, ignorando `node_modules`, `.git` etc.) |

Arquivos de texto em codificação antiga do Windows (acentos) são convertidos automaticamente. O PowerPoint antigo (.ppt) não é suportado: salve como .pptx ou PDF.

## Programas e documentos para baixar

- **Modo programador** (botão `</>` ao lado do clipe): respostas com código completo, um arquivo por bloco, com o caminho do arquivo acima de cada bloco, README e dependências.
- Cada bloco de código tem **Baixar** (com o nome do arquivo detectado) e **Copiar**.
- Cada resposta tem **Baixar ▾**: Word (.docx), LibreOffice Writer (.odt), PDF, PowerPoint (.pptx), LibreOffice Impress (.odp), Markdown, Excel/LibreOffice Calc (quando há tabelas) e **Códigos (.zip)**.
- O botão de download no topo baixa a conversa inteira nesses formatos, ou o **projeto com todos os códigos da conversa (.zip)**, com a versão mais recente de cada arquivo.

## Provedores suportados

Configuráveis em **⚙ Configurações → Provedores** (ou `⌘ ,`):

| Provedor | URL base | Chave em `apis.json` |
|---|---|---|
| ChatGPT (sua conta) | login da assinatura, via Codex | — (entrar nas Configurações) |
| FreeLLM API (local) | `http://127.0.0.1:31415/v1` | `freellmapi.api_key` |
| OpenRouter | `https://openrouter.ai/api/v1` | `openrouter.api_key` |
| Groq | `https://api.groq.com/openai/v1` | `groq.api_key` |
| Google AI Studio (Gemini) | `https://generativelanguage.googleapis.com/v1beta/openai` | `google_ai_studio.api_key` |
| FreeModel | `https://api.freemodel.dev/v1` | `freemodel.api_key` |
| Ollama (local) | `http://127.0.0.1:11434/v1` | — |
| OpenAI, Anthropic, DeepSeek, Mistral, Cerebras, Together, xAI | pré-configurados, desativados | `<nome>.api_key` |
| Personalizado | qualquer API compatível com OpenAI | chave manual ou de `apis.json` |

Para cada provedor você pode: ativar/desativar, mudar a URL, escolher a chave (lida do `apis.json` ou digitada), filtrar modelos, adicionar IDs de modelos manualmente, mostrar só modelos gratuitos e **testar a conexão**.

## Chaves de API

Por padrão as chaves são lidas de `apis.json` na pasta do projeto (o caminho pode ser alterado em **Configurações → Geral**). O arquivo é lido a cada uso, então editar uma chave lá vale na hora. As chaves **nunca são enviadas ao navegador**: a interface mostra só uma prévia mascarada.

## Modo Agente: a IA trabalha com arquivos

No seletor do campo de mensagem escolha **Chat**, **Programador** ou **Agente**. No modo **Agente**, a IA usa ferramentas para trabalhar de verdade numa **pasta de trabalho exclusiva da conversa**:

| Ferramenta | O que faz |
|---|---|
| Listar, ler, procurar | Lê código e texto com números de linha; PDF (com OCR), Word, Excel, PowerPoint e LibreOffice viram texto |
| Criar, editar, mover, apagar | Cria arquivos e pastas, troca trechos exatos, renomeia e remove |
| Executar comandos | Python, Node, npm, npx, git, deno, curl… para instalar dependências, rodar e testar programas |
| Criar documentos | Word, LibreOffice Writer, PDF, Excel, LibreOffice Calc, PowerPoint e LibreOffice Impress a partir de Markdown |
| Baixar da internet | Baixa arquivos (http/https) para a pasta |

- Ações aparecem ao vivo em cada resposta (**Ações (N)**, com o comando, a saída e os erros de cada passo).
- O painel **Arquivos** (ícone de pasta no topo) mostra a pasta: pré-visualizar texto e imagens, baixar um arquivo, uma pasta ou **tudo em .zip**, apagar e enviar arquivos (botão ou arrastar). Anexos enviados no modo Agente também vão para a pasta.
- Funciona com modelos que aceitam ferramentas: Groq (GPT OSS 120B, Llama, Qwen…), Google Gemini, OpenRouter, FreeLLM API, Ollama (modelos com tools) e **ChatGPT pela sua conta**. Se o provedor pedir para esperar (limite por minuto), o agente espera e continua sozinho.
- As pastas ficam em `~/.casagpt/workspaces/<conversa>` (fora do Google Drive) e são apagadas junto com a conversa.

**Segurança dos comandos (macOS):** cada comando roda num **sandbox do macOS** que só deixa escrever na pasta da conversa, não lê suas outras pastas (Documentos, Google Drive, chaves, `users.json`…), não abre aplicativos, não controla outros programas (AppleScript), não lê a área de transferência, não acessa o Keychain e não alcança serviços do próprio computador (`localhost`). Cada comando tem tempo limite (até 15 min). Em **Configurações → Geral → Modo Agente** dá para desligar a execução de comandos ou o acesso à internet (endereços da rede local ficam sempre bloqueados para downloads). No Windows e no Linux o agente manipula arquivos, mas a execução de comandos fica desativada.

## Esforço de raciocínio

Ao lado do modelo, na barra de mensagem, o botão **Esforço** escolhe quanto o modelo pensa antes de responder. Ele só aparece nos modelos que aceitam o ajuste e mostra apenas os níveis de cada um:

| Provedor | Modelos | Níveis |
| --- | --- | --- |
| ChatGPT (sua conta) | todos | os do próprio modelo, com o padrão indicado (ex.: Baixo, Médio, Alto, Muito alto, Máximo, Ultra) |
| Groq | GPT OSS · Qwen 3 | Baixo, Médio, Alto (Qwen também Sem raciocínio) |
| Google AI Studio | Gemini 2.5 em diante | Mínimo, Baixo, Médio, Alto |
| OpenRouter | modelos que anunciam raciocínio | Baixo, Médio, Alto |
| Ollama, FreeLLM API e outros | pelo nome (gpt-oss, Qwen 3, DeepSeek R1, Gemini…) | conforme o modelo |

- **Padrão** deixa o provedor decidir. A escolha fica salva para cada modelo e aparece na resposta ("esforço alto"). Vale também no modo Agente.
- Mais esforço deixa a resposta mais cuidadosa, porém mais lenta, e no ChatGPT gasta mais do limite da assinatura (principalmente Máximo e Ultra).
- Se o provedor recusar o nível escolhido, o Casa GPT refaz o pedido no padrão do modelo e avisa na conversa.

## Acesso à internet

O botão **Internet** (globo), ao lado do Esforço na barra de mensagem, deixa o modelo pesquisar e ler páginas para responder. A escolha fica salva no navegador.

| Provedor | Como pesquisa |
| --- | --- |
| ChatGPT (sua conta) | busca da própria OpenAI (o terminal e a execução de código continuam desligados) |
| Groq, Gemini, OpenRouter, FreeLLM API, Ollama | ferramentas do Casa GPT: `web_search` (DuckDuckGo, com o Bing de reserva) e `read_url` (páginas, PDF, Word, Excel…) |
| Modelos sem ferramentas (ex.: Allam) | respondem sem internet e a conversa avisa "sem internet" |

- As pesquisas aparecem ao vivo em **Ações (N)** e a resposta mostra "internet". O modelo é orientado a preferir fontes oficiais, citar os links e não inventar.
- Só endereços públicos: rede local, `localhost` e `file://` ficam bloqueados (também em redirecionamentos). Aos buscadores vai apenas a consulta, com identificação genérica.
- No modo Agente, as ferramentas de internet entram junto com as de arquivos, se a internet estiver liberada em **Configurações → Geral → Modo Agente**.
- Provedores gratuitos com limite por minuto (ex.: Groq) podem demorar em pesquisas longas: o Casa GPT espera, resume os resultados e tenta de novo. Para pesquisas grandes, o ChatGPT pela sua conta é o mais rápido.
- Alguns sites recusam leitores automáticos (ex.: Qconcursos responde 403); nesses casos o modelo procura outra fonte.

## Fórmulas, gráficos, diagramas, figuras e imagens

As respostas são desenhadas na tela; basta pedir ("resolva passo a passo", "mostre o gráfico", "desenhe o diagrama de corpo livre"). Os modelos já recebem as instruções desses formatos.

| O que | Como o modelo escreve | Na tela |
| --- | --- | --- |
| Fórmulas | `$…$`, `$$…$$`, `\( … \)`, `\[ … \]`, `\begin{align}`, ```` ```math ```` | KaTeX, com passo a passo alinhado, `\boxed{}` e química `\ce{}` |
| Gráficos de dados | ```` ```grafico ```` com JSON: `{"tipo":"barra","rotulos":[…],"series":[{"nome":"…","dados":[…]}]}` | linha, barras, área, pizza, rosca, dispersão, radar; baixar PNG |
| Gráficos de funções | ```` ```grafico ```` com `{"tipo":"funcao","funcoes":["x^2-5*x+6"],"intervalo":[0,5],"pontos":[{"x":2,"y":0,"nome":"raiz"}]}` | curvas, assíntotas, raízes e vértices marcados |
| Diagramas | ```` ```mermaid ```` | fluxogramas, sequências, linhas do tempo; baixar SVG |
| Figuras técnicas | ```` ```svg ```` | desenho como imagem (scripts nunca rodam); baixar SVG |
| Imagens | `![descrição](endereço)` | clique para ampliar; no modo Agente, arquivos da pasta (ex.: gráficos do matplotlib) |

- Cada gráfico, diagrama ou figura tem os botões **Código** (ver o que o modelo escreveu), **Copiar código** e **Baixar**.
- Valores em dinheiro ("R$ 10") não são confundidos com fórmulas.
- Ao baixar a resposta em Word, PDF etc., fórmulas e gráficos saem como texto (o código LaTeX/JSON).

## Ditado por voz

O botão de **microfone**, ao lado do Enviar, transforma fala em texto no campo de mensagem (português do Brasil). Clique para começar e de novo para parar; enviar também encerra o ditado.

- **Chrome, Edge e Safari** (computador e celular): reconhecimento do próprio navegador, com o texto aparecendo enquanto você fala. Precisa do endereço `https://` (acesso de qualquer lugar ou site) ou de `http://127.0.0.1`.
- **Firefox, Brave e outros**: o áudio é gravado e transcrito no servidor pelo Whisper da Groq, com a chave da Groq já configurada (até 5 minutos por vez; o áudio não fica salvo).
- Comandos falados: "vírgula", "ponto final", "ponto de interrogação", "ponto de exclamação", "dois pontos", "ponto e vírgula", "nova linha", "novo parágrafo".

## Projetos, memória e organização (v3.8)

- **Projetos**: reúnem instruções próprias, arquivos de referência (até 30; PDF, Word, Excel… o texto é lido e enviado ao modelo, até cerca de 40 mil caracteres) e as conversas de um assunto. Crie em **Projetos → +** na barra lateral; clique no nome para filtrar e em ✎ para editar. Nova conversa com o filtro ligado já nasce dentro do projeto. Excluir um projeto não apaga as conversas.
- **Personalização e memória** (ícone de cérebro na barra lateral): "o que devo saber sobre você" e "como responder" valem para todas as suas conversas. A **memória** é uma lista de fatos que você adiciona, edita, liga e desliga; o botão **Lembrar** numa mensagem sua guarda o texto lá. Nada entra na memória sem você ver.
- **Organização**: fixar, **arquivar** (aba Arquivadas), **etiquetas** (#nome, com filtro) e mover para projeto, pelo menu ⋯ de cada conversa. A **busca** olha também o texto das mensagens e mostra o trecho encontrado.
- **Refazer e comparar**: **Refazer** e **Outro modelo** guardam a resposta anterior como outra versão (‹ 1/2 ›). **Comparar versões** mostra lado a lado; **Usar esta versão** escolhe qual continua valendo.
- **Ramificar**: abre uma nova conversa com as mensagens até aquele ponto, sem mexer na original.
- **Paleta de comandos** (**⌘/Ctrl + K**): ações, projetos, modelos e conversas num só lugar. **⌘/Ctrl + ⇧ + O** nova conversa; **⌘/Ctrl + ,** configurações.

## Artefatos (v4.0)

Quando você pede algo grande e autônomo (uma página ou aplicativo HTML, um relatório, um programa completo, um gráfico, um diagrama, uma figura), a IA entrega um **artefato**: um cartão na conversa que abre num **painel ao lado**.

- **Visualizar / Código**: a página HTML roda de verdade no painel; documentos aparecem formatados; gráficos, diagramas e figuras são desenhados.
- **Editar**: você mexe no conteúdo e salva como **nova versão**. Na mensagem seguinte a IA enxerga a sua edição e continua a partir dela.
- **Versões**: ‹ v2/3 › navega entre as versões da IA e as suas edições. Pedir uma alteração gera uma nova versão do mesmo artefato.
- **Baixar / Copiar** o conteúdo, **Tela cheia** e o botão do painel na barra superior para reabrir os artefatos da conversa. Os artefatos também entram no .zip de códigos da conversa.
- **Execução isolada**: a página roda num quadro sem acesso ao Casa GPT, ao seu login, às conversas nem à rede local, e sem poder enviar dados (`connect-src 'none'`); só carrega scripts embutidos ou de CDNs conhecidas. Mesmo assim, só use "Baixar" e abra fora do programa o que você confiar.
- A publicação por link ficou de fora de propósito: publicar é tornar algo público, então só entra se você pedir.

**Desde a v5.1:**
- Tipos **apresentação** (slides) e **planilha** (com fórmulas), além de página, documento, código, gráfico, diagrama e figura.
- **Temas de cores** para documentos, apresentações e planilhas (escolha no painel; os arquivos baixados saem iguais).
- **Editar visualmente**: barra de formatação em documentos e slides, células na planilha e texto direto na página HTML. O botão Código/Markdown/CSV continua disponível.
- **Baixar** em Word, PowerPoint, Excel, PDF, HTML, imagem (PNG), Markdown, CSV ou SVG, conforme o tipo.

## Skills e assistentes (v4.1)

Em **⌘K → Assistentes e skills** (ou no atalho da barra lateral) você cria **skills** (instruções reutilizáveis, formato `SKILL.md`; importe `.md` ou `.zip`) e **assistentes** (instruções + skills + cor + modelo preferido). Digite `/` na caixa de mensagem para chamar uma skill. Há modelos prontos (engenharia elétrica, relatórios, resumo de livros…).

## Pesquisa profunda, conectores e imagens (v4.2)

- **Pesquisa profunda**: botão na caixa de mensagem. Pesquisa e lê várias fontes e entrega um relatório com citações. Leva alguns minutos.
- **Conectores (MCP)**: Configurações → Conectores (só administradores; só com o ChatGPT). Cadastre Notion ou outro servidor MCP e ligue o botão "Conectores" na mensagem. Dê ao serviço só as permissões necessárias.
- **Imagens**: `/imagem descrição`. Escolha o provedor (com chave de API) e o modelo em Configurações → Geral.

## Voz, uso e agendamentos (v4.3)

- **Falar** lê as respostas em voz alta; **Conversa por voz** fecha o ciclo (fale, pausa envia, resposta lida, microfone volta). Usa a voz do navegador.
- **Configurações → Uso**: tokens e custo estimado por modelo (o administrador informa os preços).
- **Configurações → Agendamentos**: tarefas que rodam sozinhas e guardam o resultado numa conversa com a etiqueta "agendada".
- **Projetos** aparecem como pastas na barra lateral, com as conversas de cada um logo abaixo.

## Banco de dados e cópias de segurança

Desde a v3.8 as conversas, projetos e memória ficam num banco **SQLite** (`data/casagpt.db`), embutido no Node (sem instalar nada). Na primeira abertura as conversas antigas são importadas e a pasta antiga fica em `data/chats-v3.7-backup/`. Uma cópia do banco é feita por dia em `data/backups/` (as 7 mais recentes). Para restaurar, pare o programa e troque `casagpt.db` por uma das cópias.

## Testes

`npm test` roda testes automáticos (login e senhas, banco, projetos e memória, fórmulas e gráficos, e um teste de ponta a ponta com um provedor de IA falso). Eles usam pastas temporárias e nunca tocam nos seus dados.

## Recursos

- Conversas múltiplas salvas em banco SQLite (`data/casagpt.db`), com busca no conteúdo, fixar, arquivar, etiquetas, projetos, renomear, excluir e baixar (Markdown, Word, LibreOffice, PDF, .zip de códigos).
- Projetos, memória e instruções personalizadas, ramificar conversas, versões de resposta e paleta de comandos (veja acima).
- Seletor de modelos com busca, agrupamento por provedor e favoritos ★.
- Respostas em streaming, com botão para interromper (a parte já gerada é salva).
- Exibe o raciocínio dos modelos que o fornecem (ex.: gpt-oss, Qwen) e qual modelo atendeu no modo `auto`.
- Esforço de raciocínio por modelo (Baixo, Médio, Alto… até Ultra no ChatGPT).
- Acesso à internet: pesquisa e leitura de páginas, PDFs e documentos, com links citados.
- Fórmulas, gráficos (dados e funções), diagramas, figuras técnicas e imagens nas respostas.
- Ditado por voz no campo de mensagem.
- Editar uma pergunta e reenviar; refazer a última resposta (inclusive com outro modelo).
- Anexos (até 20 por mensagem, 50 MB cada): PDF (com OCR), Office, LibreOffice, imagens, código e .zip. O texto é extraído no servidor e o progresso ("Lendo…", "Reconhecendo o texto…") aparece na conversa.
- Modo programador e downloads de código, documentos e projetos.
- Modo Agente: cria, edita e executa arquivos numa pasta de trabalho por conversa, com painel de arquivos e sandbox.
- Markdown, tabelas, código com botão de cópia e fórmulas LaTeX.
- Instruções do sistema, temperatura, limite de tokens e tamanho do histórico configuráveis.
- Tema claro/escuro e layout para celular.

## Como usar

Requisitos: Node.js 22.13+ (recomendado 24 LTS), porque o banco de dados SQLite vem embutido no Node.

**macOS:** dê dois cliques em `start.command`.
**Windows:** dê dois cliques em `start.bat`.

Ou pelo terminal:

```bash
npm install
npm run app
```

Abra http://127.0.0.1:3210.

### Modo desenvolvimento

```bash
npm run dev
```

Interface com recarga automática em http://127.0.0.1:5173 (API na 3210).

### Mudar a porta

```bash
PORT=8090 npm start
```

Por padrão o servidor escuta só em `127.0.0.1`. Para abrir na rede local (ex.: celular na mesma Wi‑Fi), use `HOST=0.0.0.0 npm start` — mas lembre que não há senha; qualquer pessoa na rede poderá usar suas chaves.

## Estrutura

```text
CasaGPT/
├── apis.json              # suas chaves (não versionar)
├── users.json             # usuários e senhas (não versionar)
├── users.example.json     # modelo de users.json
├── backup-v1/, backup-v2/ # versões anteriores (só locais; no GitHub, tags v1.0.0 e v2.0.0)
├── .github/workflows/pages.yml  # publica o site no GitHub Pages
├── data/                  # casagpt.db (conversas, projetos, memória), backups/, anexos e settings.json (criado automaticamente)
├── tests/                 # testes automáticos (npm test)
├── server/
│   ├── index.js           # API HTTP + streaming
│   ├── lib/
│   │   ├── providers.js   # listagem de modelos e chat (formato OpenAI)
│   │   ├── effort.js      # esforço de raciocínio: níveis por modelo e formato de cada provedor
│   │   ├── settings.js    # provedores, presets e leitura do apis.json
│   │   ├── attachments.js # anexos: PDF com OCR, Office, LibreOffice, planilhas, .zip
│   │   ├── chatgpt.js     # ChatGPT pela sua conta (Codex oficial; ferramentas do Casa GPT no modo Agente)
│   │   ├── agent.js       # ciclo do modo Agente (chamada de ferramentas)
│   │   ├── agentTools.js  # ferramentas: arquivos, comandos, documentos, downloads
│   │   ├── web.js         # internet: pesquisa (DuckDuckGo/Bing), leitura de páginas e bloqueio da rede local
│   │   ├── formatPrompt.js # instruções de fórmulas, gráficos, diagramas e figuras enviadas aos modelos
│   │   ├── workspace.js   # pasta de trabalho de cada conversa (caminhos confinados)
│   │   ├── sandbox.js     # execução de comandos no sandbox do macOS
│   │   ├── db.js          # banco SQLite, importação das conversas antigas e backup diário
│   │   ├── storage.js     # conversas: listar, buscar, salvar, excluir
│   │   ├── projects.js    # projetos, arquivos de referência, memória e contexto enviado ao modelo
│   │   ├── passwords.js   # senhas em hash (scrypt)
│   │   └── auth.js        # login, sessões e gerenciamento de usuários
│   └── mcp-server.js      # ferramentas do Agente para o ChatGPT (protocolo MCP)
├── src/                   # interface React
│   ├── App.jsx            # estado geral e ligação das partes
│   ├── Sidebar.jsx        # projetos, etiquetas, busca e lista de conversas
│   ├── MessageItem.jsx    # mensagem: versões, comparar, ramificar, lembrar
│   ├── Composer.jsx       # caixa de mensagem (modos, modelo, internet, voz)
│   ├── Palette.jsx        # paleta de comandos
│   ├── ArtifactPanel.jsx  # painel de artefatos (visualizar, editar, versões, baixar)
│   ├── artifacts.js       # leitura dos blocos ```artefato e das versões (cliente e servidor)
│   ├── ProjectModal.jsx, PersonalizeModal.jsx, AccountModal.jsx, UsersPanel.jsx, ChatPropsModal.jsx
│   ├── common.jsx         # peças compartilhadas (diálogo, menu Baixar, ícones de arquivo)
│   ├── AgentUI.jsx        # lista de ações e painel Arquivos do modo Agente
│   ├── ModelPicker.jsx
│   ├── EffortPicker.jsx   # botão Esforço da barra de mensagem
│   ├── VoiceButton.jsx    # ditado por voz (navegador ou Whisper da Groq)
│   ├── RichBlocks.jsx     # gráficos, diagramas, figuras, fórmulas em bloco e imagens
│   ├── chartSpec.js       # leitura do bloco ```grafico e cálculo das funções
│   ├── mathText.js        # prepara as fórmulas (\( \), \[ \], align…) para o KaTeX
│   ├── ConnectScreen.jsx  # tela de conexão do site
│   ├── LoginScreen.jsx    # tela de login
│   ├── SettingsModal.jsx
│   ├── MarkdownMessage.jsx
│   ├── codefiles.js       # detecta blocos de código e nomes de arquivo (download/.zip)
│   ├── api.js
│   └── styles.css
├── start.command / start.bat
└── package.json
```

## Saúde dos modelos (v5.0)

- Cada conversa registra se o modelo respondeu. Modelos com falha permanente (removidos pelo provedor, sem saldo, que só funcionam por outra API ou com chave inválida) somem do seletor por 24 horas; os que bateram no limite de uso aparecem como **instável**; os que responderam ganham ✓.
- No seletor: **Ocultar modelos com falha** (ligado por padrão) e, para o administrador, **Testar todos os modelos…**, que confere todos de uma vez (leva alguns minutos e usa um pouco da cota grátis dos provedores).

## Erros: recuperação automática e registro (v5.1)

- O Casa GPT ajusta a conversa ao tamanho de cada modelo e tenta de novo sozinho quando o provedor está ocupado ou com limite de uso. Quando não dá, explica o erro em português e oferece um botão para tentar com outro modelo que respondeu há pouco.
- Todos os erros (modelos, servidor e interface) ficam em `data/logs/erros.jsonl` e em Configurações → **Erros** (administrador), com os modelos que mais falharam na semana.
