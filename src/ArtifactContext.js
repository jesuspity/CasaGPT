import { createContext } from 'react';

// { open(id), byId: { [id]: artefato }, activeId } — permite que o cartão dentro da mensagem abra o painel.
export const ArtifactContext = createContext(null);
