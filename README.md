# Casa GPT v2

Interface local de chat, no estilo ChatGPT, que conversa **diretamente** com vários provedores de IA. Roda no seu computador em uma única porta (`http://127.0.0.1:3210`).

> A versão 1 (baseada no OpenCode) está preservada na pasta [`backup-v1/`](backup-v1/).

## Provedores suportados

Configuráveis em **⚙ Configurações → Provedores** (ou `⌘ ,`):

| Provedor | URL base | Chave em `apis.json` |
|---|---|---|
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

- Conversas múltiplas salvas em `data/chats/` (JSON), com busca, fixar, renomear, excluir e exportar em Markdown.
- Seletor de modelos com busca, agrupamento por provedor e favoritos ★.
- Respostas em streaming, com botão para interromper (a parte já gerada é salva).
- Exibe o raciocínio dos modelos que o fornecem (ex.: gpt-oss, Qwen) e qual modelo atendeu no modo `auto`.
- Editar uma pergunta e reenviar; refazer a última resposta (inclusive com outro modelo).
- Anexos (até 8 por mensagem, 20 MB cada; arrastar e soltar ou colar): imagens (para modelos com visão), PDF, Word (.docx), texto, CSV e código. O texto dos documentos é extraído no servidor.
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
npm run build
npm start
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
├── backup-v1/             # versão 1 preservada
├── data/                  # conversas, anexos e settings.json (criado automaticamente)
├── server/
│   ├── index.js           # API HTTP + streaming
│   └── lib/
│       ├── providers.js   # listagem de modelos e chat (formato OpenAI)
│       ├── settings.js    # provedores, presets e leitura do apis.json
│       ├── attachments.js # anexos e extração de texto (PDF/DOCX)
│       └── storage.js     # gravação das conversas
├── src/                   # interface React
│   ├── App.jsx
│   ├── ModelPicker.jsx
│   ├── SettingsModal.jsx
│   ├── MarkdownMessage.jsx
│   ├── api.js
│   └── styles.css
├── start.command / start.bat
└── package.json
```
