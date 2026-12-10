# Histórico de versões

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
