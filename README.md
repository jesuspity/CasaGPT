# Casa GPT

Interface local de chatbot inspirada na experiência do ChatGPT. Usa o **OpenCode 2.x** como backend e permite conectar provedores compatíveis com o OpenCode, incluindo OpenAI/ChatGPT.

> O Casa GPT é uma interface independente. Ele não copia nem acessa suas conversas do site ChatGPT. O histórico criado aqui é salvo pelo OpenCode no perfil local da máquina.

## Recursos da primeira versão

- Interface responsiva para desktop e celular.
- Conversas múltiplas com histórico persistente.
- Renomear e excluir conversas.
- Seleção dos modelos dos provedores conectados ao OpenCode.
- Envio de até 5 arquivos por mensagem, com limite de 20 MB por arquivo.
- Suporte de anexos do OpenCode 2.x: PDF, PNG, JPEG, GIF, WebP e arquivos de texto UTF-8. Outros formatos binários podem não ser interpretados pelo modelo.
- Markdown, tabelas, listas, blocos de código com botão de cópia e fórmulas matemáticas em LaTeX.
- Respostas atualizadas em tempo real quando o servidor fornece eventos; polling de segurança para sincronizar o histórico.
- Tema claro/escuro.
- Agente `chat` com ferramentas de execução desabilitadas: a interface funciona como chatbot, sem executar comandos no computador.

## Requisitos

1. Windows 10/11, macOS ou Linux.
2. Node.js 20.19+ (recomendado Node 22 LTS).
3. OpenCode **2.x** CLI.
4. Conta ChatGPT elegível para o método de autenticação oferecido pelo OpenCode (por exemplo, Plus ou Pro), sujeita aos limites do plano.

### Atenção à versão do OpenCode

Esta versão do Casa GPT usa a API V2 do OpenCode. Se o comando `opencode --version` mostrar `1.x` (por exemplo, `1.19.6`), atualize a CLI para 2.x antes de iniciar.

Instalação pelo npm:

```bash
npm install -g @opencode/cli
opencode --version
```

No macOS também é possível usar Homebrew:

```bash
brew install anomalyco/tap/opencode-v2
```

A documentação oficial de instalação está em https://opencode.ai/docs/.

## Instalação

Abra um terminal dentro da pasta `casa-gpt` e execute:

```bash
npm install
```

## Conectar a conta ChatGPT

Para usar sua assinatura ChatGPT Plus/Pro, execute:

```bash
npm run auth
```

No fluxo do OpenCode:

1. Selecione o provedor **OpenAI**.
2. Escolha **Sign in with ChatGPT** (ou o método OAuth ChatGPT/Codex equivalente exibido pela versão instalada).
3. Conclua o login no navegador e autorize a conexão.

As credenciais ficam no armazenamento local de autenticação do OpenCode. Não coloque tokens, senhas ou chaves neste projeto.

## Conectar outro provedor

Para abrir o seletor interativo de provedores do OpenCode, execute:

```bash
npm run auth:provider
```

Escolha um provedor e siga o método de autenticação oferecido. Alguns provedores aceitam OAuth; outros exigem uma chave de API e podem cobrar por uso ou aplicar limites gratuitos próprios. Depois, volte à interface e clique em “Verificar conexão”. O seletor exibirá os modelos dos provedores conectados.

O campo de mensagem permanece editável mesmo antes de conectar um provedor; o envio fica disponível quando houver um modelo selecionado.

## Iniciar em modo desenvolvimento

```bash
npm run dev
```

Abra no navegador:

```text
http://127.0.0.1:5173
```

O modo de desenvolvimento executa a interface Vite na porta `5173` e a API local na porta `3000`. O backend inicia automaticamente o servidor OpenCode na porta `4097`.

## Iniciar em modo produção local

```bash
npm run build
npm start
```

Abra:

```text
http://127.0.0.1:3000
```

## Scripts de conveniência

- `install-opencode.bat` / `install-opencode.command`: instala a CLI OpenCode 2.x pelo npm.
- `install.bat` / `install.command`: instala as dependências do projeto.
- `connect-chatgpt.bat` / `connect-chatgpt.command`: inicia a autenticação ChatGPT.
- `connect-provider.bat` / `connect-provider.command`: abre a seleção de outros provedores.
- `start.bat` / `start.command`: inicia o modo desenvolvimento.

No macOS, se necessário, permita a execução do arquivo `.command` com `chmod +x nome-do-arquivo.command`.

## Portas e segurança

- Interface em desenvolvimento: `127.0.0.1:5173`.
- API do Casa GPT: `127.0.0.1:3000`.
- Servidor OpenCode: `127.0.0.1:4097`.

Por padrão, os serviços escutam apenas em `127.0.0.1` (loopback), não na rede local. Isso evita expor a interface e a API do OpenCode para outros dispositivos. Não encaminhe essas portas no roteador nem publique o servidor sem adicionar autenticação e controles de acesso.

Se a porta 4097 já estiver ocupada por outro OpenCode, encerre esse processo ou defina `OPENCODE_PORT` para outra porta antes de iniciar o Casa GPT. Se o comando `opencode` não estiver no PATH, configure a variável `OPENCODE_BIN` com o caminho completo do executável.

## Uso da assinatura ChatGPT

O login ChatGPT via OpenCode permite usar modelos elegíveis com o uso contabilizado conforme as regras, franquias e limites da assinatura ChatGPT. **Não significa uso ilimitado e não transforma a assinatura em uma API pública.** O Casa GPT não usa nem cobra créditos da API OpenAI convencional nesse fluxo OAuth.

A disponibilidade de modelos, anexos e recursos depende do provedor, do modelo selecionado, da versão do OpenCode e das regras do respectivo serviço.

## Estrutura

```text
casa-gpt/
├── server/index.js
├── src/
│   ├── App.jsx
│   ├── MarkdownMessage.jsx
│   ├── main.jsx
│   └── styles.css
├── index.html
├── opencode.json
├── package.json
└── vite.config.js
```
