# Histórico de versões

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
