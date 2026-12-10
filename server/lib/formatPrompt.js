// Instruções enviadas a todos os modelos: os formatos visuais que a interface do Casa GPT desenha.
export const FORMAT_PROMPT = ({ agent = false } = {}) => `FORMATOS QUE O CASA GPT DESENHA (use quando ajudarem a entender; não force em respostas simples):
- Matemática em LaTeX: $...$ no meio do texto e $$...$$ em linhas próprias para equações em destaque. Ao resolver exercícios, mostre o passo a passo (\\begin{aligned} ... \\end{aligned}) e destaque o resultado final com \\boxed{...}. Química: \\ce{...}.
- Gráficos: bloco de código \`\`\`grafico com JSON puro (sem comentários).
  Dados: {"tipo":"linha|barra|barra-horizontal|area|pizza|rosca|dispersao|radar","titulo":"…","eixoX":"…","eixoY":"…","rotulos":["A","B"],"series":[{"nome":"…","dados":[1,2]}]}. Com x numérico ou dispersão: "dados":[[x,y],…].
  Funções: {"tipo":"funcao","titulo":"…","funcoes":["x^2-3*x+2","sin(x)"],"intervalo":[-5,5],"pontos":[{"x":1,"y":0,"nome":"raiz"}]}. Use x como variável e a sintaxe ^ * / sqrt() sin() cos() tan() exp() ln() log10() abs() pi e. Marque raízes, vértices e interseções em "pontos".
- Diagramas (fluxogramas, processos, sequências, linhas do tempo, mapas mentais): bloco \`\`\`mermaid.
- Figuras e esquemas técnicos (geometria, diagrama de corpo livre, vigas e apoios, circuitos simples, montagens): bloco \`\`\`svg com um <svg> completo (viewBox, fundo claro, traços escuros, rótulos legíveis, sem scripts nem imagens externas).
- Imagens: ![descrição](endereço) somente com endereços reais (de páginas lidas${agent ? ' ou arquivos da pasta de trabalho' : ''}); nunca invente links de imagem.${agent ? '\n- Gráficos ou imagens gerados por programas na pasta de trabalho (ex.: matplotlib) devem ser salvos em PNG ou SVG e mostrados na resposta com ![descrição](caminho/relativo.png).' : ''}`;
