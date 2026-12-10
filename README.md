# Casa GPT v3.3

Chat no estilo ChatGPT que conversa **diretamente** com vários provedores de IA (ChatGPT pela sua conta, FreeLLM API, OpenRouter, Groq, Google AI Studio, Ollama e outros), lê PDFs (inclusive digitalizados), arquivos do Office e do LibreOffice, e gera programas e documentos para baixar.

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

- **Troque as senhas padrão.** Edite o arquivo com qualquer editor; vale no próximo login, sem reiniciar.
- Trocar a senha ou remover um usuário desconecta as sessões abertas dele.
- `"admin": true` permite alterar Configurações (provedores e chaves). Cada usuário vê só as próprias conversas.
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

- O login do Casa GPT fica em `~/.casagpt/codex-home`, **separado** do app Codex do computador e fora do Google Drive. Se um novo login for cancelado ou falhar, o anterior é restaurado.
- As ferramentas do Codex (terminal, arquivos, navegador, plugins) ficam **desligadas**: o ChatGPT só responde texto e não acessa o computador, mesmo para quem entra pela internet.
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

## Recursos

- Conversas múltiplas salvas em `data/chats/` (JSON), com busca, fixar, renomear, excluir e baixar (Markdown, Word, LibreOffice, PDF, .zip de códigos).
- Seletor de modelos com busca, agrupamento por provedor e favoritos ★.
- Respostas em streaming, com botão para interromper (a parte já gerada é salva).
- Exibe o raciocínio dos modelos que o fornecem (ex.: gpt-oss, Qwen) e qual modelo atendeu no modo `auto`.
- Editar uma pergunta e reenviar; refazer a última resposta (inclusive com outro modelo).
- Anexos (até 20 por mensagem, 50 MB cada): PDF (com OCR), Office, LibreOffice, imagens, código e .zip. O texto é extraído no servidor e o progresso ("Lendo…", "Reconhecendo o texto…") aparece na conversa.
- Modo programador e downloads de código, documentos e projetos.
- Markdown, tabelas, código com botão de cópia e fórmulas LaTeX.
- Instruções do sistema, temperatura, limite de tokens e tamanho do histórico configuráveis.
- Tema claro/escuro e layout para celular.

## Como usar

Requisitos: Node.js 20.19+ (recomendado 22 LTS).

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
├── data/                  # conversas, anexos e settings.json (criado automaticamente)
├── server/
│   ├── index.js           # API HTTP + streaming
│   └── lib/
│       ├── providers.js   # listagem de modelos e chat (formato OpenAI)
│       ├── settings.js    # provedores, presets e leitura do apis.json
│       ├── attachments.js # anexos: PDF com OCR, Office, LibreOffice, planilhas, .zip
│       ├── chatgpt.js     # ChatGPT pela sua conta (Codex oficial, sem ferramentas)
│       └── storage.js     # gravação das conversas
├── src/                   # interface React
│   ├── App.jsx
│   ├── ModelPicker.jsx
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
