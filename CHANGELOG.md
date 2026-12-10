# Histórico de versões

## 0.2.0 — correção de conexão e suporte a vários provedores

- Campo de mensagem e anexos continuam disponíveis mesmo antes de conectar um modelo.
- O envio só é habilitado quando existe um modelo selecionado.
- O seletor passa a listar modelos de todos os provedores conectados ao OpenCode, não apenas OpenAI.
- Adicionado `npm run auth:provider` para abrir o seletor interativo de provedores.
- A tela de conexão passa a exibir erros reais das consultas de provedores/modelos e dados básicos de diagnóstico.
- Mantida a autenticação ChatGPT com `npm run auth`.

## 0.1.0

- Primeira versão da interface local.
